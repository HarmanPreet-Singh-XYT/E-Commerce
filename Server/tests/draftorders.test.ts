import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';
import { setTransport } from '../lib/mailer';

/**
 * Admin-created orders. Before this there was no way to write an order the store had
 * taken by phone or on account, and POS wrote to a ledger the rest of the system (tax,
 * returns, settlements) could not see.
 *
 * A draft must behave like a draft: no stock taken, no money owed, nothing emailed.
 * Converting it must behave exactly like a checkout.
 */
const withAddress = async (userid: number, country = 'US') => {
  await db.query(`INSERT INTO addresses (addresstype, contactnumber, addressline1, city, state, country, postalcode, username, userid, is_default)
                  VALUES ('HOME','+15551234567','1 Test St','Town','State',$1,'90210','Tester',$2,true)`, [country, userid]);
};

describe('draft orders', () => {
  beforeEach(async () => { await resetData(); setTransport(undefined); });

  it('creates a draft with a customer and shows it in the list', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    const res = await api.post('/api/admin/drafts', { userid: u.userid, note: 'Phone order' }, a.token);
    expect(res.status).toBe(201);
    expect(res.body.draft.status).toBe('open');

    const list = await api.get('/api/admin/drafts?status=open', a.token);
    expect(list.status).toBe(200);
    expect(list.body.drafts.map((d: any) => d.draftid)).toContain(res.body.draft.draftid);
  });

  it('takes no stock and creates no order until it is converted', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;

    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 3 }, a.token);

    // Still a draft: stock untouched, no order, no money owed.
    expect(await stockOf(p.productid)).toBe(10);
    expect((await db.query(`SELECT count(*)::int n FROM orders`)).rows[0].n).toBe(0);
  });

  it('prices the draft from the catalogue', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 2 }, a.token);

    const detail = await api.get(`/api/admin/drafts/${draft.draftid}`, a.token);
    expect(detail.status).toBe(200);
    expect(detail.body.pricing.subtotal).toBe(40);
  });

  it('merges a repeated line and updates a quantity', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 10, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;

    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 2 }, a.token);
    const after = await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 3 }, a.token);
    expect(after.body.items).toHaveLength(1);
    expect(after.body.items[0].quantity).toBe(5);

    const itemid = after.body.items[0].draftitemid;
    const patched = await api.patch(`/api/admin/drafts/${draft.draftid}/items/${itemid}`, { quantity: 7 }, a.token);
    expect(patched.body.items[0].quantity).toBe(7);
  });

  it('removes a line, and a quantity of 0 removes it too', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 10, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;

    const added = await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 2 }, a.token);
    const itemid = added.body.items[0].draftitemid;
    const zeroed = await api.patch(`/api/admin/drafts/${draft.draftid}/items/${itemid}`, { quantity: 0 }, a.token);
    expect(zeroed.body.items).toHaveLength(0);
  });

  it('converts into a real order, taking stock once', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 3 }, a.token);

    const conv = await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token);
    expect(conv.status).toBe(200);
    const orderid = conv.body.orderid;

    const row = await orderRow(orderid);
    expect(row.order.orderstatus).toBe('Confirmed');
    // 3 x 20 of goods. The draft converts as cash-on-delivery, so it carries the same
    // shipping and COD fee a customer checkout would: the total is not just the goods.
    expect(Number(row.order.subtotal)).toBe(60);
    expect(await stockOf(p.productid)).toBe(7);

    const after = await api.get(`/api/admin/drafts/${draft.draftid}`, a.token);
    expect(after.body.draft.status).toBe('converted');
    expect(after.body.draft.converted_orderid).toBe(orderid);
  });

  it('refuses to convert twice', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(200);
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(400);
    // Stock was only taken once.
    expect(await stockOf(p.productid)).toBe(9);
  });

  it('cannot convert a draft with no customer', async () => {
    const a = await makeUser('admin', false);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { email: 'buyer@test.local' }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);
    // No customer means no address to ship to: reported as a missing address.
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(404);
  });

  it('cannot convert an empty draft', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    // An empty basket is reported the same way checkout reports one.
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(404);
  });

  it('refuses to change or add to a converted draft', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);
    await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token);

    expect((await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token)).status).toBe(409);
    expect((await api.patch(`/api/admin/drafts/${draft.draftid}`, { note: 'changed' }, a.token)).status).toBe(409);
  });

  it('cancels a draft without creating an order', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);

    expect((await api.post(`/api/admin/drafts/${draft.draftid}/cancel`, {}, a.token)).status).toBe(200);
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(400);
    expect((await db.query(`SELECT count(*)::int n FROM orders`)).rows[0].n).toBe(0);
    expect(await stockOf(p.productid)).toBe(10);
  });

  it('applies the coupon at conversion, not at draft time', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 100, variants: false });
    const { makeCoupon } = await import('./helpers');
    const c = await makeCoupon({ pct: 10 });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid, couponCode: c.code }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);

    // Drafting consumed nothing.
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(0);

    const conv = await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token);
    expect(Number((await orderRow(conv.body.orderid)).order.discount_amount)).toBe(10);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(1);
  });

  it('keeps a converted draft but deletes an open one', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });

    const open = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    expect((await api.delete(`/api/admin/drafts/${open.draftid}`, {}, a.token)).status).toBe(200);

    const conv = (await api.post('/api/admin/drafts', { userid: u.userid }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${conv.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);
    await api.post(`/api/admin/drafts/${conv.draftid}/convert`, {}, a.token);
    expect((await api.delete(`/api/admin/drafts/${conv.draftid}`, {}, a.token)).status).toBe(409);
  });

  it('rejects a card-link draft at conversion, because the customer pays it', async () => {
    const a = await makeUser('admin', false);
    const u = await makeUser('customer', false);
    await withAddress(u.userid);
    const p = await makeProduct({ price: 20, variants: false });
    const draft = (await api.post('/api/admin/drafts', { userid: u.userid, paymentTerms: 'card_link' }, a.token)).body.draft;
    await api.post(`/api/admin/drafts/${draft.draftid}/items`, { productid: p.productid, quantity: 1 }, a.token);
    expect((await api.post(`/api/admin/drafts/${draft.draftid}/convert`, {}, a.token)).status).toBe(400);
  });

  it('is admin-only', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/drafts', u.token)).status).toBe(403);
    expect((await api.post('/api/admin/drafts', { userid: u.userid }, u.token)).status).toBe(403);
  });
});
