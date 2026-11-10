import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeCoupon, makeGiftCard, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder } from '../lib/orders';

beforeEach(async () => {
  await resetData();
  await db.query(`DELETE FROM contact_queries WHERE name LIKE 'TEST %'`);
});

const makeSeller = async (name = 'TEST Shop') => {
  const admin = await makeUser('admin');
  const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: name }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { admin, user, sellerId: a.body.seller_id as number };
};
const listing = async (token: string, over: Record<string, unknown> = {}) => {
  const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
  return (await api.post('/api/seller/products', { title: 'TEST Item', description: 'd', categoryID: cat, price: 20, discount: 20, stock: 5, images: [{ link: 'https://example.com/a.png', alt: 'a' }], ...over }, token)).body.productid as number;
};

describe('products: delete and image text', () => {
  it('lets a seller delete a never-ordered product but not one with order history, or someone else’s', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const fresh = await listing(a.user.token); const sold = await listing(a.user.token, { title: 'TEST Sold' }); const theirs = await listing(b.user.token, { title: 'TEST Theirs' });
    const buyer = await makeUser();
    await placeCodOrder({ userid: buyer.userid, items: [{ productid: sold, colorid: 0, sizeid: 0, quantity: 1 }] });
    expect((await api.delete(`/api/seller/products/${theirs}`, {}, a.user.token)).status).toBe(404);
    expect((await api.delete(`/api/seller/products/${sold}`, {}, a.user.token)).status).toBe(409);
    expect((await api.delete(`/api/seller/products/${fresh}`, {}, a.user.token)).status).toBe(200);
    expect((await db.query(`SELECT 1 FROM products WHERE productid = $1`, [fresh])).rowCount).toBe(0);
    expect((await db.query(`SELECT 1 FROM productimages WHERE productid = $1`, [fresh])).rowCount).toBe(0);
  });

  it('lets an admin delete an unordered product and edit an image description', async () => {
    const admin = await makeUser('admin');
    const p = await makeProduct({ variants: false });
    const img = (await db.query(`SELECT imageid FROM productimages WHERE productid = $1`, [p.productid])).rows[0].imageid;
    expect((await api.patch(`/api/admin/images/${img}`, { alt: 'A red jacket' }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT imgalt FROM productimages WHERE imageid = $1`, [img])).rows[0].imgalt).toBe('A red jacket');
    expect((await api.patch(`/api/admin/images/${img}`, { alt: '' }, admin.token)).status).toBe(400);
    expect((await api.delete(`/api/admin/products/${p.productid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/products/${p.productid}`, {}, admin.token)).status).toBe(404);
  });
});

describe('orders: tracking correction and internal notes', () => {
  it('lets an admin fix tracking and keep notes the customer never sees', async () => {
    const admin = await makeUser('admin'); const buyer = await makeUser();
    const p = await makeProduct({ variants: false });
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }] });
    expect((await api.patch(`/api/admin/orders/${orderid}/tracking`, { trackingnumber: 'TRK-001' }, admin.token)).status).toBe(409); // not shipping yet
    await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Shipped', trackingnumber: 'WRONG1' }, admin.token);
    expect((await api.patch(`/api/admin/orders/${orderid}/tracking`, { trackingnumber: 'RIGHT22', carrier: 'DHL' }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT trackingnumber, carrier FROM shipping WHERE orderid = $1`, [orderid])).rows[0]).toEqual({ trackingnumber: 'RIGHT22', carrier: 'DHL' });

    const note = await api.post(`/api/admin/orders/${orderid}/notes`, { note: 'Customer called, wants a weekend delivery' }, admin.token);
    expect(note.status).toBe(201);
    const detail = await api.get(`/api/admin/orders/${orderid}`, admin.token);
    expect(detail.body.history.some((h: any) => h.note?.includes('weekend') && h.internal)).toBe(true);
    const customerView = await api.post('/api/user/orders/timeline', { orderID: orderid }, buyer.token);
    expect(JSON.stringify(customerView.body.history)).not.toMatch(/weekend|Tracking changed/);
    expect((await api.delete(`/api/admin/orders/${orderid}/notes/${note.body.historyid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/orders/${orderid}/notes/${note.body.historyid}`, {}, admin.token)).status).toBe(404);
    expect((await api.post(`/api/admin/orders/999999999/notes`, { note: 'x' }, admin.token)).status).toBe(404);
  });

  it('lets a seller correct their tracking number until delivery', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const pid = await listing(s.user.token);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: pid, colorid: 0, sizeid: 0, quantity: 1 }] });
    expect((await api.patch(`/api/seller/orders/${orderid}/tracking`, { trackingnumber: 'NOPE123' }, s.user.token)).status).toBe(409); // nothing shipped yet
    await api.post(`/api/seller/orders/${orderid}/ship`, { trackingnumber: 'TYPO111' }, s.user.token);
    expect((await api.patch(`/api/seller/orders/${orderid}/tracking`, { trackingnumber: 'FIXED222', carrier: 'UPS' }, s.user.token)).status).toBe(200);
    expect((await db.query(`SELECT tracking_number, carrier FROM orderitems WHERE orderid = $1`, [orderid])).rows[0]).toEqual({ tracking_number: 'FIXED222', carrier: 'UPS' });
    expect((await db.query(`SELECT trackingnumber FROM shipping WHERE orderid = $1`, [orderid])).rows[0].trackingnumber).toBe('FIXED222');
    const stranger = await makeSeller('TEST Other');
    expect((await api.patch(`/api/seller/orders/${orderid}/tracking`, { trackingnumber: 'HACK333' }, stranger.user.token)).status).toBe(404);
    await api.post(`/api/seller/orders/${orderid}/deliver`, {}, s.user.token);
    expect((await api.patch(`/api/seller/orders/${orderid}/tracking`, { trackingnumber: 'LATE444' }, s.user.token)).status).toBe(409);
  });
});

describe('coupons, gift cards, messages', () => {
  it('lets an admin take a coupon back from a customer and shows how many hold it', async () => {
    const admin = await makeUser('admin'); const c = await makeUser();
    const cp = await makeCoupon({ isPublic: false });
    await api.post(`/api/admin/coupons/${cp.couponid}/assign`, { userid: c.userid }, admin.token);
    const row = (await api.get('/api/admin/coupons', admin.token)).body.coupons.find((x: any) => x.couponid === cp.couponid);
    expect(row.holders).toBe(1);
    expect((await api.delete(`/api/admin/coupons/${cp.couponid}/assign/${c.userid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/coupons/${cp.couponid}/assign/${c.userid}`, {}, admin.token)).status).toBe(404);
  });

  it('deletes an unused gift card but keeps one that paid for an order', async () => {
    const admin = await makeUser('admin');
    const unused = await makeGiftCard(10); const used = await makeGiftCard(10);
    const buyer = await makeUser(); const p = await makeProduct({ variants: false });
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }] });
    await db.query(`UPDATE orders SET gift_card_id = $2 WHERE orderid = $1`, [orderid, used.cardid]);
    expect((await api.delete(`/api/admin/gift-cards/${used.cardid}`, {}, admin.token)).status).toBe(409);
    expect((await api.delete(`/api/admin/gift-cards/${unused.cardid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/gift-cards/${unused.cardid}`, {}, admin.token)).status).toBe(404);
  });

  it('deletes a support message', async () => {
    const admin = await makeUser('admin');
    const q = await db.query(`INSERT INTO contact_queries (name, email, number, method, message) VALUES ('TEST Spammer','s@test.local','1234567890','email','buy now') RETURNING queryid`);
    expect((await api.delete(`/api/admin/messages/${q.rows[0].queryid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/messages/${q.rows[0].queryid}`, {}, admin.token)).status).toBe(404);
  });
});

describe('customer accounts: edit and delete', () => {
  it('edits a profile, re-verifies a changed email, and refuses clashes', async () => {
    const admin = await makeUser('admin'); const c = await makeUser(); const other = await makeUser();
    expect((await api.patch(`/api/admin/customers/${c.userid}`, {}, admin.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/customers/${c.userid}`, { username: 'Renamed Person', mobile_number: '+15550001111' }, admin.token)).status).toBe(200);
    const fresh = `new${Date.now()}@test.local`;
    expect((await api.patch(`/api/admin/customers/${c.userid}`, { email: fresh }, admin.token)).status).toBe(200);
    const row = (await db.query(`SELECT username, email, email_verified_at FROM users WHERE userid = $1`, [c.userid])).rows[0];
    expect(row).toMatchObject({ username: 'Renamed Person', email: fresh, email_verified_at: null });
    expect((await api.patch(`/api/admin/customers/${c.userid}`, { email: other.email }, admin.token)).status).toBe(409);
    expect((await api.patch(`/api/admin/customers/${c.userid}`, { mobile_number: 'abc' }, admin.token)).status).toBe(400);
  });

  it('deletes (anonymises) a customer, but not an admin, yourself, or someone with orders in flight', async () => {
    const admin = await makeUser('admin'); const other = await makeUser('admin'); const c = await makeUser(); const busy = await makeUser();
    expect((await api.delete(`/api/admin/customers/${admin.userid}`, {}, admin.token)).status).toBe(400);
    expect((await api.delete(`/api/admin/customers/${other.userid}`, {}, admin.token)).status).toBe(409);
    const p = await makeProduct({ variants: false });
    await placeCodOrder({ userid: busy.userid, items: [{ productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }] });
    expect((await api.delete(`/api/admin/customers/${busy.userid}`, {}, admin.token)).status).toBe(409);
    expect((await api.delete(`/api/admin/customers/${c.userid}`, {}, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT username, deleted_at FROM users WHERE userid = $1`, [c.userid])).rows[0].username).toBe('Deleted user');
    expect((await api.get(`/api/admin/customers/${c.userid}`, admin.token)).status).toBe(404);
  });
});

describe('sellers: admin edits and the seller leaving', () => {
  it('lets an admin edit any seller’s business details, label-only ones included', async () => {
    const admin = await makeUser('admin');
    const label = await api.post('/api/admin/sellers', { company_name: 'TEST Label' }, admin.token);
    expect((await api.patch(`/api/admin/sellers/${label.body.seller_id}`, { company_name: 'TEST Label Ltd', business_description: 'Handmade', payout_details: 'IBAN 9' }, admin.token)).status).toBe(200);
    const d = await api.get(`/api/admin/sellers/${label.body.seller_id}`, admin.token);
    expect(d.body.seller).toMatchObject({ company_name: 'TEST Label Ltd', business_description: 'Handmade', payout_details: 'IBAN 9' });
    const s = await makeSeller('TEST Real');
    expect((await api.patch(`/api/admin/sellers/${s.sellerId}`, { phone_number: '+15557776666' }, admin.token)).status).toBe(200);
  });

  it('lets a seller close their account once nothing is left to fulfil', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const pid = await listing(s.user.token);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: pid, colorid: 0, sizeid: 0, quantity: 1 }] });
    const blocked = await api.post('/api/seller/close', {}, s.user.token);
    expect(blocked.status).toBe(409);
    await api.post(`/api/seller/orders/${orderid}/ship`, { trackingnumber: 'CLOSE-1' }, s.user.token);
    expect((await api.post('/api/seller/close', {}, s.user.token)).status).toBe(409); // shipped but not delivered yet
    await api.post(`/api/seller/orders/${orderid}/deliver`, {}, s.user.token);
    expect((await api.post('/api/seller/close', {}, s.user.token)).status).toBe(200);
    expect((await db.query(`SELECT archived_at FROM products WHERE productid = $1`, [pid])).rows[0].archived_at).not.toBeNull();
    expect((await api.get('/api/seller/me', s.user.token)).body.seller.status).toBe('closed');
    expect((await api.get('/api/seller/earnings', s.user.token)).status).toBe(200); // can still see the money
    expect((await api.post('/api/seller/products', {}, s.user.token)).status).toBe(403);
    expect((await api.get(`/api/sellers/${s.sellerId}`)).status).toBe(404);
    // the store can bring them back
    expect((await api.post(`/api/admin/sellers/${s.sellerId}/status`, { status: 'approved' }, s.admin.token)).status).toBe(200);
    expect((await db.query(`SELECT archived_at FROM products WHERE productid = $1`, [pid])).rows[0].archived_at).toBeNull();
  });
});
