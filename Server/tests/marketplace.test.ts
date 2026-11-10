import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder, refundOrder, cancelOrder } from '../lib/orders';
import { sellerBalance } from '../lib/sellers';

beforeEach(resetData);

const apply = (token: string, name = 'TEST Shop') => api.post('/api/seller/apply', { accept_terms: true, company_name: name, business_description: 'We sell things', payout_details: 'IBAN 123' }, token);

/** An approved seller with an account, plus the admin who approved them. */
const makeSeller = async (name = 'TEST Shop') => {
  const admin = await makeUser('admin');
  const user = await makeUser();
  const a = await apply(user.token, name);
  expect(a.status).toBe(201);
  const ok = await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  expect(ok.status).toBe(200);
  return { admin, user, sellerId: a.body.seller_id as number };
};
const listing = async (token: string, over: Record<string, unknown> = {}) => {
  const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
  const r = await api.post('/api/seller/products', { title: 'TEST Seller Item', description: 'nice', categoryID: cat, price: 100, discount: 80, stock: 10, images: [{ link: 'https://example.com/a.png', alt: 'a' }], ...over }, token);
  expect(r.status).toBe(201);
  return r.body.productid as number;
};
const order = async (userid: number, productid: number, quantity = 1) =>
  (await placeCodOrder({ userid, items: [{ productid, colorid: 0, sizeid: 0, quantity }] })).orderid;

describe('applying and approval', () => {
  it('lets a customer apply, keeps them out until approved, then lets them in', async () => {
    const admin = await makeUser('admin');
    const user = await makeUser();
    expect((await api.get('/api/seller/me', user.token)).status).toBe(404);
    const a = await apply(user.token);
    expect(a.status).toBe(201);
    expect((await apply(user.token)).status).toBe(409);
    const me = await api.get('/api/seller/me', user.token);
    expect(me.body.seller.status).toBe('pending');
    expect((await api.get('/api/seller/products', user.token)).status).toBe(403);
    expect((await api.get('/api/admin/stats', admin.token)).body.pendingSellers).toBeGreaterThan(0);
    expect((await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, user.token)).status).toBe(403);

    await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
    expect((await api.get('/api/seller/products', user.token)).status).toBe(200);
  });

  it('validates the application', async () => {
    const user = await makeUser();
    expect((await api.post('/api/seller/apply', { accept_terms: true, company_name: 'x' }, user.token)).status).toBe(400);
    expect((await api.post('/api/seller/apply', { accept_terms: true, company_name: 'Okay Co', store_url: 'javascript:alert(1)' }, user.token)).status).toBe(400);
  });

  it('rejects an application and sends nothing live', async () => {
    const admin = await makeUser('admin');
    const user = await makeUser();
    const a = await apply(user.token);
    expect((await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'rejected', note: 'Not a fit' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/seller/orders', user.token)).status).toBe(403);
    expect((await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'suspended' }, admin.token)).status).toBe(409);
  });
});

describe('selling', () => {
  it('creates listings the seller owns, and only those', async () => {
    const { user } = await makeSeller();
    const other = await makeSeller('TEST Other');
    const mine = await listing(user.token);
    const theirs = await listing(other.user.token, { title: 'TEST Theirs' });
    const platform = (await makeProduct({ variants: false })).productid;
    expect((await api.patch(`/api/seller/products/${mine}`, { price: 120, discount: 90 }, user.token)).status).toBe(200);
    expect((await api.patch(`/api/seller/products/${theirs}`, { price: 1 }, user.token)).status).toBe(404);
    expect((await api.patch(`/api/seller/products/${platform}/details`, { description: 'hax' }, user.token)).status).toBe(404);
    expect((await api.post(`/api/seller/products/${theirs}/stock`, { delta: 5 }, user.token)).status).toBe(404);
    expect((await api.post(`/api/seller/products/${mine}/stock`, { delta: 5 }, user.token)).status).toBe(200);
    const images = (await api.get(`/api/seller/products/${theirs}`, user.token));
    expect(images.status).toBe(404);
    const list = (await api.get('/api/seller/products', user.token)).body.products;
    expect(list.map((p: any) => p.productid)).toEqual([mine]);
    // a seller cannot give a product to someone else
    await api.patch(`/api/seller/products/${mine}/details`, { sellerID: other.sellerId }, user.token);
    expect((await db.query(`SELECT seller_id FROM products WHERE productid = $1`, [mine])).rows[0].seller_id).toBe(user.userid ? (await db.query(`SELECT seller_id FROM sellers WHERE userid = $1`, [user.userid])).rows[0].seller_id : null);
  });

  it('snapshots commission and earnings on each order item and notifies nothing for platform items', async () => {
    const { user, sellerId } = await makeSeller();
    const buyer = await makeUser();
    const pid = await listing(user.token, { price: 100, discount: 50 });
    const platform = (await makeProduct({ variants: false })).productid;
    const oid = await placeCodOrder({ userid: buyer.userid, items: [{ productid: pid, colorid: 0, sizeid: 0, quantity: 2 }, { productid: platform, colorid: 0, sizeid: 0, quantity: 1 }] }).then(r => r.orderid);
    const items = (await db.query(`SELECT productid, seller_id, commission_percent, seller_earning FROM orderitems WHERE orderid = $1 ORDER BY orderitemid`, [oid])).rows;
    expect(items[0].seller_id).toBe(sellerId);
    expect(Number(items[0].commission_percent)).toBe(10);
    expect(Number(items[0].seller_earning)).toBe(90); // 2 x 50 less 10%
    expect(items[1].seller_id).toBeNull();
    expect(Number(items[1].seller_earning)).toBe(0);
    // changing the rate later does not touch what was already earned
    await api.put(`/api/admin/sellers/${sellerId}/commission`, { commission_percent: 25 }, (await makeUser('admin')).token);
    expect(Number((await db.query(`SELECT seller_earning FROM orderitems WHERE orderitemid = $1`, [(await db.query(`SELECT orderitemid FROM orderitems WHERE orderid = $1 AND seller_id IS NOT NULL`, [oid])).rows[0].orderitemid])).rows[0].seller_earning)).toBe(90);
    const next = await order(buyer.userid, pid, 1);
    expect(Number((await db.query(`SELECT seller_earning FROM orderitems WHERE orderid = $1`, [next])).rows[0].seller_earning)).toBe(37.5);
  });

  it('shows only the seller their own items, with the delivery address', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const pa = await listing(a.user.token, { title: 'TEST A item' }); const pb = await listing(b.user.token, { title: 'TEST B item' });
    const oid = await placeCodOrder({ userid: buyer.userid, items: [{ productid: pa, colorid: 0, sizeid: 0, quantity: 1 }, { productid: pb, colorid: 0, sizeid: 0, quantity: 1 }] }).then(r => r.orderid);
    const mine = await api.get(`/api/seller/orders/${oid}`, a.user.token);
    expect(mine.status).toBe(200);
    expect(mine.body.items.map((i: any) => i.title)).toEqual(['TEST A item']);
    expect(mine.body.order.addressline1).toBe('1 Test St');
    expect(JSON.stringify(mine.body)).not.toContain(buyer.email);
    const stranger = await makeSeller('TEST C');
    expect((await api.get(`/api/seller/orders/${oid}`, stranger.user.token)).status).toBe(404);
    expect((await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'ZZ123' }, stranger.user.token)).status).toBe(404);
  });
});

describe('fulfilment moves the order along', () => {
  it('ships and delivers a single-seller order', async () => {
    const { user } = await makeSeller();
    const buyer = await makeUser();
    const oid = await order(buyer.userid, await listing(user.token));
    expect((await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: '' }, user.token)).status).toBe(400);
    expect((await api.post(`/api/seller/orders/${oid}/deliver`, {}, user.token)).status).toBe(409);
    expect((await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'TRK12345', carrier: 'DHL' }, user.token)).status).toBe(200);
    const shipped = (await db.query(`SELECT o.orderstatus, s.trackingnumber FROM orders o JOIN shipping s ON s.orderid = o.orderid WHERE o.orderid = $1`, [oid])).rows[0];
    expect(shipped).toMatchObject({ orderstatus: 'Shipped', trackingnumber: 'TRK12345' });
    expect((await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'AGAIN' }, user.token)).status).toBe(409);
    expect((await api.post(`/api/seller/orders/${oid}/deliver`, {}, user.token)).status).toBe(200);
    expect((await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [oid])).rows[0].orderstatus).toBe('Delivered');
  });

  it('waits for every seller before an order counts as shipped', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const pa = await listing(a.user.token, { title: 'TEST A item' }); const pb = await listing(b.user.token, { title: 'TEST B item' });
    const oid = await placeCodOrder({ userid: buyer.userid, items: [{ productid: pa, colorid: 0, sizeid: 0, quantity: 1 }, { productid: pb, colorid: 0, sizeid: 0, quantity: 1 }] }).then(r => r.orderid);
    const status = async () => (await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [oid])).rows[0].orderstatus;
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'A-1111' }, a.user.token);
    expect(await status()).toBe('Processing');
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'B-2222' }, b.user.token);
    expect(await status()).toBe('Shipped');
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, a.user.token);
    expect(await status()).toBe('Shipped');
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, b.user.token);
    expect(await status()).toBe('Delivered');
  });

  it('keeps items in step when an admin ships, delivers or cancels the whole order', async () => {
    const { user } = await makeSeller();
    const admin = await makeUser('admin');
    const buyer = await makeUser();
    const pid = await listing(user.token);
    const o1 = await order(buyer.userid, pid); const o2 = await order(buyer.userid, pid);
    await api.patch(`/api/admin/orders/${o1}/status`, { status: 'Shipped', trackingnumber: 'ADM123' }, admin.token);
    await api.patch(`/api/admin/orders/${o1}/status`, { status: 'Delivered' }, admin.token);
    expect((await db.query(`SELECT fulfilment_status FROM orderitems WHERE orderid = $1`, [o1])).rows[0].fulfilment_status).toBe('Delivered');
    await cancelOrder(o2);
    expect((await db.query(`SELECT fulfilment_status FROM orderitems WHERE orderid = $1`, [o2])).rows[0].fulfilment_status).toBe('Cancelled');
  });
});

describe('earnings and payouts', () => {
  it('holds earnings until the return window passes, then pays out exactly what is available', async () => {
    const { user, sellerId, admin } = await makeSeller();
    const buyer = await makeUser();
    const pid = await listing(user.token, { price: 100, discount: 100 });
    const oid = await order(buyer.userid, pid, 1);
    expect(await sellerBalance(sellerId)).toMatchObject({ pending: 90, available: 0, paidOut: 0 });
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'TRK-9999' }, user.token);
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, user.token);
    expect(await sellerBalance(sellerId)).toMatchObject({ pending: 90, available: 0 });
    expect((await api.post(`/api/admin/sellers/${sellerId}/payouts`, { amount: 10, method: 'Bank transfer' }, admin.token)).status).toBe(409);

    await db.query(`UPDATE orderitems SET delivered_at = now() - interval '40 days' WHERE orderid = $1`, [oid]);
    expect(await sellerBalance(sellerId)).toMatchObject({ pending: 0, available: 90 });
    expect((await api.post(`/api/admin/sellers/${sellerId}/payouts`, { amount: 100, method: 'Bank transfer' }, admin.token)).status).toBe(409);
    const paid = await api.post(`/api/admin/sellers/${sellerId}/payouts`, { amount: 60, method: 'Bank transfer', reference: 'TX-1' }, admin.token);
    expect(paid.status).toBe(201);
    expect(await sellerBalance(sellerId)).toMatchObject({ available: 30, paidOut: 60 });
    const earnings = await api.get('/api/seller/earnings', user.token);
    expect(earnings.body.balance.available).toBe(30);
    expect((await api.get('/api/seller/payouts', user.token)).body.payouts).toHaveLength(1);
    expect((await api.get(`/api/admin/sellers/${sellerId}`, admin.token)).body.payouts).toHaveLength(1);
  });

  it('takes earnings back when the order is refunded or cancelled', async () => {
    const { user, sellerId } = await makeSeller();
    const buyer = await makeUser();
    const pid = await listing(user.token, { price: 100, discount: 100 });
    const kept = await order(buyer.userid, pid);
    const cancelled = await order(buyer.userid, pid);
    await cancelOrder(cancelled);
    expect((await sellerBalance(sellerId)).pending).toBe(90);
    await api.post(`/api/seller/orders/${kept}/ship`, { trackingnumber: 'TRK-7777' }, user.token);
    await api.post(`/api/seller/orders/${kept}/deliver`, {}, user.token);
    await refundOrder(kept, { restock: true });
    expect(await sellerBalance(sellerId)).toMatchObject({ pending: 0, available: 0, lifetime: 0 });
  });

  it('shows a refund after payout as money owed', async () => {
    const { user, sellerId, admin } = await makeSeller();
    const buyer = await makeUser();
    const oid = await order(buyer.userid, await listing(user.token, { price: 100, discount: 100 }));
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'TRK-5555' }, user.token);
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, user.token);
    await db.query(`UPDATE orderitems SET delivered_at = now() - interval '40 days' WHERE orderid = $1`, [oid]);
    await api.post(`/api/admin/sellers/${sellerId}/payouts`, { amount: 90, method: 'PayPal' }, admin.token);
    await refundOrder(oid, {});
    expect((await sellerBalance(sellerId)).available).toBe(-90);
  });
});

describe('suspension and the public store', () => {
  it('pulls listings on suspend and restores only those on reinstate', async () => {
    const { user, sellerId, admin } = await makeSeller();
    const live = await listing(user.token, { title: 'TEST Live' });
    const hidden = await listing(user.token, { title: 'TEST Hidden' });
    expect((await api.post(`/api/seller/products/${hidden}/archive`, { archived: true }, user.token)).status).toBe(200);
    expect((await api.get(`/api/sellers/${sellerId}`)).body.products.map((p: any) => p.productid)).toEqual([live]);

    await api.post(`/api/admin/sellers/${sellerId}/status`, { status: 'suspended', note: 'Complaints' }, admin.token);
    expect((await db.query(`SELECT archived_at FROM products WHERE productid = $1`, [live])).rows[0].archived_at).not.toBeNull();
    expect((await api.get(`/api/sellers/${sellerId}`)).status).toBe(404);
    expect((await api.post('/api/seller/products', {}, user.token)).status).toBe(403);
    expect((await api.get('/api/seller/orders', user.token)).status).toBe(200); // can still settle existing orders

    await api.post(`/api/admin/sellers/${sellerId}/status`, { status: 'approved' }, admin.token);
    expect((await db.query(`SELECT archived_at FROM products WHERE productid = $1`, [live])).rows[0].archived_at).toBeNull();
    expect((await db.query(`SELECT archived_at FROM products WHERE productid = $1`, [hidden])).rows[0].archived_at).not.toBeNull();
  });

  it('keeps contact and payout details off the public page and does not let an admin-hidden product be restored by the seller', async () => {
    const { user, sellerId, admin } = await makeSeller();
    const pid = await listing(user.token);
    const pub = await api.get(`/api/sellers/${sellerId}`);
    expect(JSON.stringify(pub.body)).not.toMatch(/IBAN|@test\.local/);
    await api.post(`/api/admin/products/${pid}/archive`, { archived: true }, admin.token);
    expect((await api.post(`/api/seller/products/${pid}/archive`, { archived: false }, user.token)).status).toBe(403);
  });

  it('label-only sellers earn nothing and cannot be given payouts', async () => {
    const admin = await makeUser('admin');
    const label = await api.post('/api/admin/sellers', { company_name: 'TEST Label Co' }, admin.token);
    const pid = (await makeProduct({ variants: false, sellerId: label.body.seller_id })).productid;
    const buyer = await makeUser();
    const oid = await order(buyer.userid, pid);
    const row = (await db.query(`SELECT seller_id, seller_earning FROM orderitems WHERE orderid = $1`, [oid])).rows[0];
    expect(row.seller_id).toBeNull();
    expect(Number(row.seller_earning)).toBe(0);
    expect((await api.post(`/api/admin/sellers/${label.body.seller_id}/payouts`, { amount: 5, method: 'x1' }, admin.token)).status).toBe(409);
  });

  it('stops a seller from deleting their account with a seller profile', async () => {
    const { user } = await makeSeller();
    const r = await api.post('/api/user/delete-account', { password: 'x' }, user.token);
    expect([400, 403, 409]).toContain(r.status);
  });
});

// ------------------------------------------------------------------ completion

import { createCardIntent, fulfillIntent } from '../lib/orders';
import { setIntentStatus, store } from './fakeStripe';
import { getStripe } from '../lib/stripeClient';
import { stockOf } from './helpers';

const twoSellerOrder = async (userid: number, a: { token: string }, b: { token: string }, qtyA = 1) => {
  const pa = await listing(a.token, { title: 'TEST A item', price: 100, discount: 100, stock: 5 });
  const pb = await listing(b.token, { title: 'TEST B item', price: 50, discount: 50, stock: 5 });
  const oid = await placeCodOrder({ userid, items: [{ productid: pa, colorid: 0, sizeid: 0, quantity: qtyA }, { productid: pb, colorid: 0, sizeid: 0, quantity: 1 }] }).then(r => r.orderid);
  return { oid, pa, pb };
};

describe('a seller cancelling their own items', () => {
  it('cancels just their lines, restocks, lowers the amount due and leaves other sellers alone', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const { oid, pa } = await twoSellerOrder(buyer.userid, a.user, b.user);
    expect(await stockOf(pa)).toBe(4);
    const before = (await db.query(`SELECT totalamount, subtotal FROM orders WHERE orderid = $1`, [oid])).rows[0];
    expect(Number(before.totalamount)).toBe(170); // 100 + 50 + 15 COD fee + 5 shipping

    expect((await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'x' }, a.user.token)).status).toBe(400);
    const r = await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'Out of stock' }, a.user.token);
    expect(r.status).toBe(200);
    expect(r.body.orderCancelled).toBe(false);
    expect(await stockOf(pa)).toBe(5);
    const after = (await db.query(`SELECT o.totalamount, o.subtotal, o.orderstatus, p.amount FROM orders o JOIN payments p ON p.orderid = o.orderid WHERE o.orderid = $1`, [oid])).rows[0];
    expect(Number(after.subtotal)).toBe(50);
    expect(Number(after.totalamount)).toBe(70);
    expect(Number(after.amount)).toBe(70);
    expect((await sellerBalance(a.sellerId)).pending).toBe(0);
    expect((await sellerBalance(b.sellerId)).pending).toBe(45);
    // the cancelled line is gone from what the customer sees and from the seller's actions
    expect((await api.post('/api/user/orders/timeline', { orderID: oid }, buyer.token)).body.items).toHaveLength(1);
    expect((await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'Again' }, a.user.token)).status).toBe(409);
    // B can still ship, and now that is the whole order
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'B-TRACK1' }, b.user.token);
    expect((await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [oid])).rows[0].orderstatus).toBe('Shipped');
  });

  it('cancels the whole order when it was the last thing in it, and cannot touch another seller’s items', async () => {
    const a = await makeSeller('TEST A'); const stranger = await makeSeller('TEST S');
    const buyer = await makeUser();
    const oid = await order(buyer.userid, await listing(a.user.token));
    expect((await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'Nope nope' }, stranger.user.token)).status).toBe(404);
    const r = await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'Cannot supply' }, a.user.token);
    expect(r.body.orderCancelled).toBe(true);
    expect((await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [oid])).rows[0].orderstatus).toBe('Cancelled');
  });

  it('refunds a paid card order for just the cancelled share, without shrinking the other seller’s earnings', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const pa = await listing(a.user.token, { title: 'TEST A item', price: 100, discount: 100 });
    const pb = await listing(b.user.token, { title: 'TEST B item', price: 100, discount: 100 });
    const items = [{ productid: pa, colorid: 0, sizeid: 0, quantity: 1 }, { productid: pb, colorid: 0, sizeid: 0, quantity: 1 }];
    const { clientSecret } = await createCardIntent({ userid: buyer.userid, items, source: 'product' });
    const intentId = clientSecret!.replace('_secret', '');
    setIntentStatus(intentId, 'succeeded');
    const { orderid } = await fulfillIntent(await getStripe().paymentIntents.retrieve(intentId));
    expect(store.intents.get(intentId)!.amount).toBe(20500); // 200 + 5 shipping

    const r = await api.post(`/api/seller/orders/${orderid}/cancel-items`, { reason: 'Damaged in storage' }, a.user.token);
    expect(r.body.refunded).toBe(100);
    expect(store.refunds.at(-1)).toMatchObject({ payment_intent: intentId, amount: 10000 });
    const pay = (await db.query(`SELECT paymentstatus, refunded_amount, item_refunded FROM payments WHERE orderid = $1`, [orderid])).rows[0];
    expect(pay.paymentstatus).toBe('Partially Refunded');
    expect(Number(pay.item_refunded)).toBe(100);
    expect((await sellerBalance(b.sellerId)).pending).toBe(90); // untouched by A's refund
    // the store then refunds the rest: now B's earnings go too
    await refundOrder(orderid, {});
    expect((await sellerBalance(b.sellerId)).lifetime).toBe(0);
  });

  it('will not self-cancel on an order paid with a gift card', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const { oid } = await twoSellerOrder(buyer.userid, a.user, b.user);
    await db.query(`UPDATE orders SET gift_card_amount = 10 WHERE orderid = $1`, [oid]);
    expect((await api.post(`/api/seller/orders/${oid}/cancel-items`, { reason: 'Out of stock' }, a.user.token)).status).toBe(409);
  });
});

describe('what the customer sees of multi-seller shipping', () => {
  it('lists one parcel per seller with its own tracking', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const { oid } = await twoSellerOrder(buyer.userid, a.user, b.user);
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'A-AAAA1', carrier: 'DHL' }, a.user.token);
    const t = (await api.post('/api/user/orders/timeline', { orderID: oid }, buyer.token)).body;
    expect(t.shipments).toHaveLength(2);
    const sent = t.shipments.find((s: any) => s.sender === 'TEST A');
    expect(sent).toMatchObject({ status: 'Shipped', trackingnumber: 'A-AAAA1', carrier: 'DHL' });
    expect(t.shipments.find((s: any) => s.sender === 'TEST B')).toMatchObject({ status: 'Pending', trackingnumber: null });
  });
});

describe('automatic payouts through Stripe Connect', () => {
  const deliveredOrder = async (s: { user: { token: string }; sellerId: number }, buyerId: number) => {
    const oid = await order(buyerId, await listing(s.user.token, { price: 100, discount: 100 }));
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'TRK-3333' }, s.user.token);
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, s.user.token);
    await db.query(`UPDATE orderitems SET delivered_at = now() - interval '40 days' WHERE orderid = $1`, [oid]);
    return oid;
  };

  it('onboards a seller, then pays out by transfer once the account is ready', async () => {
    const s = await makeSeller();
    const buyer = await makeUser();
    await deliveredOrder(s, buyer.userid);
    expect((await api.post(`/api/admin/sellers/${s.sellerId}/payouts`, { amount: 50, viaStripe: true }, s.admin.token)).status).toBe(409); // not connected

    const link = await api.post('/api/seller/stripe/onboard', {}, s.user.token);
    expect(link.status).toBe(200);
    expect(link.body.url).toMatch(/connect\.stripe\.test/);
    expect((await api.get('/api/seller/stripe/status', s.user.token)).body).toEqual({ connected: true, ready: false });
    expect((await api.post(`/api/admin/sellers/${s.sellerId}/payouts`, { amount: 50, viaStripe: true }, s.admin.token)).status).toBe(409);

    const acct = [...store.accounts.values()][0];
    acct.details_submitted = true; acct.capabilities.transfers = 'active';
    expect((await api.get('/api/seller/stripe/status', s.user.token)).body).toEqual({ connected: true, ready: true });

    const paid = await api.post(`/api/admin/sellers/${s.sellerId}/payouts`, { amount: 60, viaStripe: true }, s.admin.token);
    expect(paid.status).toBe(201);
    expect(paid.body.reference).toMatch(/^tr_test_/);
    expect(store.transfers.at(-1)).toMatchObject({ amount: 6000, destination: acct.id });
    expect(await sellerBalance(s.sellerId)).toMatchObject({ available: 30, paidOut: 60 });
    expect((await api.get(`/api/seller/payouts`, s.user.token)).body.payouts[0]).toMatchObject({ method: 'Stripe' });
  });

  it('records nothing when Stripe refuses the transfer', async () => {
    const s = await makeSeller();
    const buyer = await makeUser();
    await deliveredOrder(s, buyer.userid);
    await api.post('/api/seller/stripe/onboard', {}, s.user.token);
    const acct = [...store.accounts.values()][0];
    acct.details_submitted = true; acct.capabilities.transfers = 'active';
    await api.get('/api/seller/stripe/status', s.user.token);
    store.failTransfers = true;
    expect((await api.post(`/api/admin/sellers/${s.sellerId}/payouts`, { amount: 60, viaStripe: true }, s.admin.token)).status).toBeGreaterThanOrEqual(400);
    expect((await sellerBalance(s.sellerId)).paidOut).toBe(0);
  });
});

describe('sellers weighing in on returns', () => {
  it('records each seller’s view of a return on a shared order for the store to see', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const buyer = await makeUser();
    const { oid } = await twoSellerOrder(buyer.userid, a.user, b.user);
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'A-RET11' }, a.user.token);
    await api.post(`/api/seller/orders/${oid}/ship`, { trackingnumber: 'B-RET22' }, b.user.token);
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, a.user.token);
    await api.post(`/api/seller/orders/${oid}/deliver`, {}, b.user.token);
    const ret = await api.post('/api/user/returns', { orderID: oid, reason: 'Arrived broken' }, buyer.token);
    expect(ret.status).toBe(201);
    const rid = ret.body.returnid;
    const mine = await api.get('/api/seller/returns', a.user.token);
    expect(mine.body.returns[0]).toMatchObject({ returnid: rid, sole_seller: false });
    expect((await api.put(`/api/seller/returns/${rid}/note`, { decision: 'Disagree', note: 'It shipped intact' }, a.user.token)).status).toBe(200);
    expect((await api.put(`/api/seller/returns/${rid}/note`, { decision: 'Maybe' }, b.user.token)).status).toBe(400);
    expect((await api.put(`/api/seller/returns/${rid}/note`, { decision: 'Agree' }, (await makeSeller('TEST Z')).user.token)).status).toBe(404);
    const admin = await makeUser('admin');
    const list = await api.get('/api/admin/returns', admin.token);
    const row = list.body.returns.find((x: any) => x.returnid === rid);
    expect(row.seller_notes).toEqual([{ seller: 'TEST A', decision: 'Disagree', note: 'It shipped intact' }]);
    expect(row.sellers).toBe(2);
  });
});
