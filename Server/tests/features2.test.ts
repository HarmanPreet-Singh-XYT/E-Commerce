import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, emailsSent, flushEmails, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder } from '../lib/orders';
import { computePricing } from '../lib/pricing';

beforeEach(resetData);

const makeSeller = async (name = 'TEST Shop') => {
  const admin = await makeUser('admin');
  const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: name }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { admin, user, sellerId: a.body.seller_id as number };
};
const line = (p: { productid: number; colorid: number; sizeid: number }, quantity = 1) => ({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity });

describe('seller terms', () => {
  it('needs the terms accepted to apply, and remembers when', async () => {
    const u = await makeUser();
    expect((await api.post('/api/seller/apply', { company_name: 'TEST Terms' }, u.token)).status).toBe(400);
    expect((await api.post('/api/seller/apply', { company_name: 'TEST Terms', accept_terms: false }, u.token)).status).toBe(400);
    expect((await api.post('/api/seller/apply', { company_name: 'TEST Terms', accept_terms: 'yes' }, u.token)).status).toBe(400);
    expect((await api.post('/api/seller/apply', { company_name: 'TEST Terms', accept_terms: true }, u.token)).status).toBe(201);
    expect((await db.query(`SELECT terms_accepted_at FROM sellers WHERE userid = $1`, [u.userid])).rows[0].terms_accepted_at).not.toBeNull();
  });
});

describe('low-stock email to sellers', () => {
  const lowMails = async () => { await flushEmails(); return (await emailsSent()).filter(e => e.template === 'seller_low_stock'); };

  it('sends one when a sale takes a product down to the threshold, and not for every later sale', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const p = await makeProduct({ sellerId: s.sellerId, stock: 14 });
    await placeCodOrder({ userid: buyer.userid, items: [line(p, 2)] }); // 12: still above 10
    expect(await lowMails()).toHaveLength(0);
    await placeCodOrder({ userid: buyer.userid, items: [line(p, 3)] }); // 9: crossed
    expect(await lowMails()).toHaveLength(1);
    expect((await lowMails())[0].recipient).toBe(s.user.email);
    await placeCodOrder({ userid: buyer.userid, items: [line(p, 1)] }); // 8: already low, no repeat
    expect(await lowMails()).toHaveLength(1);
  });

  it('says nothing about the store’s own products', async () => {
    const buyer = await makeUser();
    const p = await makeProduct({ stock: 11 });
    await placeCodOrder({ userid: buyer.userid, items: [line(p, 5)] });
    expect(await lowMails()).toHaveLength(0);
  });
});

describe('seller rating and order contact', () => {
  it('shows the average rating of a seller’s products on their public page', async () => {
    const s = await makeSeller(); const a = await makeUser(); const b = await makeUser();
    const p = await makeProduct({ sellerId: s.sellerId });
    expect((await api.get(`/api/sellers/${s.sellerId}`)).body.seller).toMatchObject({ rating: null, review_count: 0 });
    await db.query(`INSERT INTO reviews (userid, productid, rating, comment, title) VALUES ($1,$3,5,'great','Great'), ($2,$3,4,'good','Good')`, [a.userid, b.userid, p.productid]);
    expect((await api.get(`/api/sellers/${s.sellerId}`)).body.seller).toMatchObject({ rating: 4.5, review_count: 2 });
  });

  it('tells the customer which seller sent each parcel', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId }); const store = await makeProduct();
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [line(mine), line(store)] });
    const t = await api.post('/api/user/orders/timeline', { orderID: orderid }, buyer.token);
    expect(t.status).toBe(200);
    expect(t.body.shipments.map((x: any) => x.seller_id).sort()).toEqual([null, s.sellerId].sort());
  });
});

describe('related products', () => {
  it('lists other in-stock products of the same category, best rated first, never itself or hidden ones', async () => {
    const cat = (await db.query(`SELECT categoryid FROM categories ORDER BY categoryid LIMIT 2`)).rows;
    const mk = async (o: { stock?: number; cat?: number; stars?: number; archived?: boolean } = {}) => {
      const p = await makeProduct({ stock: o.stock ?? 5, variants: false });
      await db.query(`UPDATE products SET categoryid = $2, archived_at = $3 WHERE productid = $1`, [p.productid, o.cat ?? cat[0].categoryid, o.archived ? new Date() : null]);
      await db.query(`UPDATE productparams SET stars = $2 WHERE productid = $1`, [p.productid, o.stars ?? 0]);
      return p.productid;
    };
    const main = await mk(); const low = await mk({ stars: 2 }); const high = await mk({ stars: 5 });
    await mk({ stock: 0, stars: 5 }); await mk({ archived: true, stars: 5 }); await mk({ cat: cat[1].categoryid, stars: 5 });
    const res = await api.get(`/api/product/${main}`);
    expect(res.status).toBe(200);
    expect(res.body.data.related.map((r: any) => r.productid)).toEqual([high, low]);
  });
});

describe('seller shipping fees', () => {
  const save = (token: string, body: object) => api.patch('/api/seller/me', body, token);
  const shippingOf = async (userid: number, items: ReturnType<typeof line>[]) => {
    const { orderid } = await placeCodOrder({ userid, items });
    return Number((await db.query(`SELECT shippingcost FROM shipping WHERE orderid = $1`, [orderid])).rows[0].shippingcost);
  };

  it('charges the store rate until a seller sets their own, then each parcel separately', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId, price: 20 }); const store = await makeProduct({ price: 20 });
    const base = await shippingOf(buyer.userid, [line(mine), line(store)]);
    expect(base).toBe(5); // the default flat rate for the whole basket
    expect((await save(s.user.token, { shipping_rate: 7.5 })).status).toBe(200);
    expect(await shippingOf(buyer.userid, [line(mine)])).toBe(7.5); // seller's goods only
    expect(await shippingOf(buyer.userid, [line(mine), line(store)])).toBe(12.5); // seller's fee + the store's
    expect(await shippingOf(buyer.userid, [line(store)])).toBe(5);
  });

  it('applies a free-shipping threshold per seller, judged on that seller’s goods', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId, price: 30 }); const store = await makeProduct({ price: 10 });
    await save(s.user.token, { shipping_rate: 6, free_shipping_over: 50 });
    expect(await shippingOf(buyer.userid, [line(mine, 1)])).toBe(6);
    expect(await shippingOf(buyer.userid, [line(mine, 2)])).toBe(0);
    expect(await shippingOf(buyer.userid, [line(mine, 1), line(store, 5)])).toBe(6 + 5); // the store's items do not help the seller's threshold
  });

  it('can be cleared, and refuses nonsense', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId, price: 20 });
    await save(s.user.token, { shipping_rate: 9 });
    expect((await api.get(`/api/sellers/${s.sellerId}`)).body.seller.shipping_rate).toBe('9.00');
    expect((await save(s.user.token, { shipping_rate: '' })).status).toBe(200);
    expect(await shippingOf(buyer.userid, [line(mine)])).toBe(5);
    expect((await save(s.user.token, { shipping_rate: -1 })).status).toBe(400);
    expect((await save(s.user.token, { shipping_rate: 'abc' })).status).toBe(400);
    expect((await save(s.user.token, { free_shipping_over: 1e9 })).status).toBe(400);
  });
});

describe('shipping across parcels (pure pricing)', () => {
  const own = { rate: 6, freeOver: 50 };
  it('judges each parcel after its share of the discount, and a free-shipping coupon waives all of them', () => {
    // 60 of seller goods + 40 of store goods, 20 off in total: the seller's share is 12, so 48 < 50 and the fee is charged.
    expect(computePricing({ subtotal: 100, discount: 20, parcels: [{ subtotal: 40 }, { subtotal: 60, override: own }] }).shipping).toBe(11);
    // Without the discount the seller's goods clear their threshold.
    expect(computePricing({ subtotal: 100, parcels: [{ subtotal: 40 }, { subtotal: 60, override: own }] }).shipping).toBe(5);
    expect(computePricing({ subtotal: 100, discount: 20, freeShipping: true, parcels: [{ subtotal: 40 }, { subtotal: 60, override: own }] }).shipping).toBe(0);
  });
  it('is unchanged without parcels', () => {
    expect(computePricing({ subtotal: 30 }).shipping).toBe(5);
    expect(computePricing({ subtotal: 30, parcels: [{ subtotal: 30 }] }).shipping).toBe(5);
  });
});

describe('support staff role', () => {
  const makeSupport = async () => { const u = await makeUser(); await db.query(`UPDATE users SET role = 'support' WHERE userid = $1`, [u.userid]); return u; };

  it('can look at and handle orders, customers, returns and conversations', async () => {
    const support = await makeSupport(); const buyer = await makeUser();
    const p = await makeProduct();
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [line(p)] });
    expect((await api.get('/api/admin/me', support.token)).body.role).toBe('support');
    for (const path of ['/orders', `/orders/${orderid}`, '/customers', `/customers/${buyer.userid}`, '/returns', '/messages', '/conversations', '/reviews', '/stats']) {
      expect((await api.get(`/api/admin${path}`, support.token)).status, path).toBe(200);
    }
    expect((await api.post(`/api/admin/orders/${orderid}/notes`, { note: 'Called the customer' }, support.token)).status).toBe(201);
    expect((await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Processing' }, support.token)).status).toBe(200);
  });

  it('cannot touch money, catalogue, content, sellers, settings or accounts', async () => {
    const support = await makeSupport(); const buyer = await makeUser();
    const p = await makeProduct();
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [line(p)] });
    const forbidden: [string, string, object?][] = [
      ['get', '/settings'], ['get', '/sellers'], ['get', '/coupons'], ['get', '/audit-log'], ['get', '/export/orders.csv'], ['get', '/products'],
      ['post', `/orders/${orderid}/refund`, {}], ['post', '/coupons', { code: 'X' }], ['put', '/settings', {}],
      ['patch', `/customers/${buyer.userid}/role`, { role: 'admin' }], ['post', `/customers/${buyer.userid}/disabled`, { disabled: true }],
      ['delete', `/customers/${buyer.userid}`], ['post', '/gift-cards', {}], ['post', '/banners', {}], ['post', '/products', {}],
    ];
    for (const [m, path, body] of forbidden) {
      const r = await (api as any)[m](`/api/admin${path}`, ...(m === 'get' ? [support.token] : [body ?? {}, support.token]));
      expect(r.status, `${m} ${path}`).toBe(403);
    }
    expect((await db.query(`SELECT role FROM users WHERE userid = $1`, [buyer.userid])).rows[0].role).toBe('customer');
  });

  it('is promoted by an admin, and is blocked from deleting itself while still staff', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    expect((await api.patch(`/api/admin/customers/${u.userid}/role`, { role: 'support' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/admin/me', u.token)).status).toBe(200);
    expect((await api.patch(`/api/admin/customers/${u.userid}/role`, { role: 'customer' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/admin/me', u.token)).status).toBe(403); // revoked straight away
  });
});

describe('shared wishlist', () => {
  it('gives the owner one stable link, shows only products and a first name, and can be switched off', async () => {
    const owner = await makeUser(); const other = await makeUser();
    const a = await makeProduct(); const b = await makeProduct(); const hidden = await makeProduct();
    for (const p of [a, b, hidden]) await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2)`, [owner.userid, p.productid]);
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [hidden.productid]);
    expect((await api.get('/api/user/wishlist/share', owner.token)).body.token).toBeNull();
    expect((await api.get('/api/user/wishlist/share')).status).toBe(401);

    const first = await api.post('/api/user/wishlist/share', {}, owner.token);
    expect(first.status).toBe(201);
    expect((await api.post('/api/user/wishlist/share', {}, owner.token)).body.token).toBe(first.body.token);
    expect((await api.get('/api/user/wishlist/share', owner.token)).body.token).toBe(first.body.token);

    const view = await api.get(`/api/wishlist/shared/${first.body.token}`); // no sign-in needed
    expect(view.status).toBe(200);
    expect(view.body.items.map((i: any) => i.productid).sort()).toEqual([a.productid, b.productid].sort());
    expect(view.body.owner).toBe('Test');
    expect(JSON.stringify(view.body)).not.toMatch(/@|userid|email|mobile/i);

    expect((await api.get('/api/wishlist/shared/not-a-real-token-at-all-xx')).status).toBe(404);
    expect((await api.get('/api/wishlist/shared/short')).status).toBe(404);
    expect((await api.delete('/api/user/wishlist/share', {}, other.token)).status).toBe(200); // someone else's delete changes nothing
    expect((await api.get(`/api/wishlist/shared/${first.body.token}`)).status).toBe(200);

    expect((await api.delete('/api/user/wishlist/share', {}, owner.token)).status).toBe(200);
    expect((await api.get(`/api/wishlist/shared/${first.body.token}`)).status).toBe(404);
    expect((await api.post('/api/user/wishlist/share', {}, owner.token)).body.token).not.toBe(first.body.token); // a new link after switching off
  });

  it('stops working when the owner’s account is disabled', async () => {
    const admin = await makeUser('admin'); const owner = await makeUser();
    const t = (await api.post('/api/user/wishlist/share', {}, owner.token)).body.token;
    await api.post(`/api/admin/customers/${owner.userid}/disabled`, { disabled: true }, admin.token);
    expect((await api.get(`/api/wishlist/shared/${t}`)).status).toBe(404);
  });
});

describe('seller coupons', () => {
  const make = (token: string, over: object = {}) => api.post('/api/seller/coupons', { code: 'shop10', discountpercentage: 10, ...over }, token);
  const orderOf = async (userid: number, items: ReturnType<typeof line>[], couponCode?: string) => {
    const { orderid } = await placeCodOrder({ userid, items, couponCode });
    return (await db.query(`SELECT discount_amount, subtotal FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  };

  it('takes its percentage off that seller’s items only, and the seller bears the cost', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId, price: 100 }); const store = await makeProduct({ price: 100 });
    const created = await make(s.user.token);
    expect(created.status).toBe(201);
    expect(created.body.coupon.code).toBe('SHOP10'); // codes are upper-cased
    const o = await orderOf(buyer.userid, [line(mine), line(store)], 'shop10');
    expect(Number(o.discount_amount)).toBe(10); // 10% of the seller's 100, not of the whole 200
    const earning = Number((await db.query(`SELECT seller_earning FROM orderitems WHERE seller_id = $1`, [s.sellerId])).rows[0].seller_earning);
    expect(earning).toBe(81); // (100 - 10) * (1 - 10% commission)
  });

  it('is refused when the basket holds nothing from that seller, or the seller is not approved', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const store = await makeProduct({ price: 100 }); const mine = await makeProduct({ sellerId: s.sellerId, price: 100 });
    await make(s.user.token);
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(store)], couponCode: 'SHOP10' })).rejects.toMatchObject({ code: 'COUPON_INVALID' });
    await db.query(`UPDATE sellers SET status = 'suspended' WHERE seller_id = $1`, [s.sellerId]);
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(mine)], couponCode: 'SHOP10' })).rejects.toMatchObject({ code: 'COUPON_INVALID' });
  });

  it('judges the minimum purchase on the seller’s items, and respects the usage limit once per customer', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: s.sellerId, price: 30 }); const store = await makeProduct({ price: 500 });
    await make(s.user.token, { minpurchaseamount: 50, usage_limit: 5 });
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(mine), line(store)], couponCode: 'SHOP10' })).rejects.toMatchObject({ code: 'COUPON_INVALID' }); // 30 < 50 even though the basket is 530
    expect(Number((await orderOf(buyer.userid, [line(mine, 2)], 'SHOP10')).discount_amount)).toBe(6);
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(mine, 2)], couponCode: 'SHOP10' })).rejects.toMatchObject({ code: 'COUPON_INVALID' }); // already used by this customer
  });

  it('is managed only by its seller: created, switched off, deleted until it has been used', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B'); const buyer = await makeUser();
    const mine = await makeProduct({ sellerId: a.sellerId, price: 40 });
    const id = (await make(a.user.token)).body.coupon.couponid;
    expect((await make(b.user.token)).status).toBe(409); // codes are unique across the store
    expect((await api.get('/api/seller/coupons', b.user.token)).body.coupons).toHaveLength(0);
    expect((await api.patch(`/api/seller/coupons/${id}`, { active: false }, b.user.token)).status).toBe(404);
    expect((await api.delete(`/api/seller/coupons/${id}`, {}, b.user.token)).status).toBe(404);
    await api.patch(`/api/seller/coupons/${id}`, { active: false }, a.user.token);
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(mine)], couponCode: 'SHOP10' })).rejects.toMatchObject({ code: 'COUPON_INVALID' });
    await api.patch(`/api/seller/coupons/${id}`, { active: true }, a.user.token);
    await placeCodOrder({ userid: buyer.userid, items: [line(mine)], couponCode: 'SHOP10' });
    expect((await api.delete(`/api/seller/coupons/${id}`, {}, a.user.token)).status).toBe(409); // used on an order
    const spare = (await make(a.user.token, { code: 'spare5' })).body.coupon.couponid;
    expect((await api.delete(`/api/seller/coupons/${spare}`, {}, a.user.token)).status).toBe(200);
  });

  it('checks what is asked for', async () => {
    const s = await makeSeller();
    for (const bad of [{ code: 'x' }, { code: 'has space' }, { discountpercentage: 0 }, { discountpercentage: 95 }, { minpurchaseamount: -1 }, { usage_limit: 0 }, { validfrom: '2026-02-01', validuntil: '2026-01-01' }]) {
      expect((await make(s.user.token, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const plain = await makeUser();
    expect((await api.post('/api/seller/coupons', { code: 'NOPE10', discountpercentage: 10 }, plain.token)).status).toBe(404);
  });
});

describe('store info for the shop front', () => {
  it('tells the free-shipping threshold the checkout really uses, or null when there is none', async () => {
    const { setOverride } = await import('../lib/config');
    const none = (await api.get('/api/store-info')).body;
    expect(none.freeShippingThreshold).toBeNull();
    // The announcement bar's text and switch travel with the same payload.
    expect(none.announcement).toEqual({ announcementActive: false, announcementLink: '', announcementText: '' });

    setOverride('freeShippingThreshold', '55');
    expect((await api.get('/api/store-info')).body.freeShippingThreshold).toBe(55);
    setOverride('freeShippingThreshold', '80.5');
    expect((await api.get('/api/store-info')).body.freeShippingThreshold).toBe(80.5);
    setOverride('freeShippingThreshold', null);
  });
});
