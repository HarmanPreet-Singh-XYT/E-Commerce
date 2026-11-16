import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';
import { setTransport } from '../lib/mailer';

// The checkout schema requires colour and size explicitly, even when the product has none.
const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) =>
  api.post('/api/payment-on-delivery/create-order', {
    userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1, ...extra,
  });

/**
 * Editing an order after it was placed. Before this the only post-placement change was
 * cancel-and-rebuild, which distorted settlements, loyalty and the customer's history.
 */
describe('editing an order', () => {
  beforeEach(async () => { await resetData(); setTransport(undefined); });

  const place = async (qty = 1, price = 20) => {
    const u = await makeUser('customer'); // with an address: an order needs somewhere to ship
    const p = await makeProduct({ price, variants: false });
    const o = await cod(u, p, { quantity: qty });
    return { u, p, orderid: o.body.orderid as number };
  };

  const edit = async (orderid: number, items: unknown[], token: string, note?: string) =>
    api.put(`/api/admin/orders/${orderid}/items`, { items, note }, token);

  it('reports what can be edited on a fresh order', async () => {
    const { orderid } = await place();
    const a = await makeUser('admin', false);
    const res = await api.get(`/api/admin/orders/${orderid}/edit`, a.token);
    expect(res.status).toBe(200);
    expect(res.body.editable).toBe(true);
    expect(res.body.items).toHaveLength(1);
  });

  it('raises the quantity, taking only the extra stock and re-pricing the order', async () => {
    const { p, orderid } = await place(1, 20);
    const a = await makeUser('admin', false);
    // Stock started at 10; one was taken, so 9 remain.
    expect(await stockOf(p.productid)).toBe(9);

    const res = await edit(orderid, [{ productid: p.productid, quantity: 3 }], a.token);
    expect(res.status).toBe(200);
    // Only two more came out of stock.
    expect(await stockOf(p.productid)).toBe(7);
    expect(Number((await orderRow(orderid)).order.subtotal)).toBe(60);
  });

  it('lowers the quantity and puts the difference back on the shelf', async () => {
    const { p, orderid } = await place(4, 10);
    const a = await makeUser('admin', false);
    expect(await stockOf(p.productid)).toBe(6);

    const res = await edit(orderid, [{ productid: p.productid, quantity: 1 }], a.token);
    expect(res.status).toBe(200);
    expect(await stockOf(p.productid)).toBe(9);
    expect(Number((await orderRow(orderid)).order.subtotal)).toBe(10);
  });

  it('adds a product that was not on the order', async () => {
    const { p, orderid } = await place(1, 20);
    const a = await makeUser('admin', false);
    const extra = await makeProduct({ price: 30, variants: false });

    const res = await edit(orderid, [
      { productid: p.productid, quantity: 1 },
      { productid: extra.productid, quantity: 2 },
    ], a.token);
    expect(res.status).toBe(200);
    expect(await stockOf(extra.productid)).toBe(8);
    const items = (await db.query(`SELECT productid, quantity FROM orderitems WHERE orderid = $1 ORDER BY orderitemid`, [orderid])).rows;
    expect(items).toHaveLength(2);
    expect(Number((await orderRow(orderid)).order.subtotal)).toBe(80);
  });

  it('removes a product, returning its stock', async () => {
    const { p, orderid } = await place(1, 20);
    const a = await makeUser('admin', false);
    const extra = await makeProduct({ price: 30, variants: false });
    await edit(orderid, [{ productid: p.productid, quantity: 1 }, { productid: extra.productid, quantity: 1 }], a.token);
    expect(await stockOf(extra.productid)).toBe(9);

    const res = await edit(orderid, [{ productid: p.productid, quantity: 1 }], a.token);
    expect(res.status).toBe(200);
    expect(await stockOf(extra.productid)).toBe(10);
    expect(Number((await orderRow(orderid)).order.subtotal)).toBe(20);
  });

  it('writes an audit line noting the old and new total', async () => {
    const { p, orderid } = await place(1, 20);
    const a = await makeUser('admin', false);
    await edit(orderid, [{ productid: p.productid, quantity: 2 }], a.token, 'customer called');
    const history = (await db.query(`SELECT note FROM order_status_history WHERE orderid = $1`, [orderid])).rows.map(r => r.note);
    expect(history.some((n: string) => n.includes('Order edited') && n.includes('customer called'))).toBe(true);
  });

  it('refuses to edit an order that has shipped', async () => {
    const { p, orderid } = await place();
    const a = await makeUser('admin', false);
    await db.query(`UPDATE orderitems SET fulfilment_status = 'Shipped' WHERE orderid = $1`, [orderid]);
    const res = await edit(orderid, [{ productid: p.productid, quantity: 2 }], a.token);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/shipped/i);
  });

  it('refuses to edit a cancelled order', async () => {
    const { p, orderid } = await place();
    const a = await makeUser('admin', false);
    await db.query(`UPDATE orders SET orderstatus = 'Cancelled' WHERE orderid = $1`, [orderid]);
    const res = await edit(orderid, [{ productid: p.productid, quantity: 2 }], a.token);
    expect(res.status).toBe(409);
  });

  it('refuses an empty item list, pointing at cancellation', async () => {
    const { orderid } = await place();
    const a = await makeUser('admin', false);
    const res = await edit(orderid, [], a.token);
    expect(res.status).toBe(400);
  });

  it('refuses a quantity outside 1-99', async () => {
    const { p, orderid } = await place();
    const a = await makeUser('admin', false);
    expect((await edit(orderid, [{ productid: p.productid, quantity: 0 }], a.token)).status).toBe(400);
    expect((await edit(orderid, [{ productid: p.productid, quantity: 500 }], a.token)).status).toBe(400);
  });

  it('refuses a product that no longer exists', async () => {
    const { p, orderid } = await place();
    const a = await makeUser('admin', false);
    const res = await edit(orderid, [{ productid: 99_999_999, quantity: 1 }], a.token);
    expect(res.status).toBe(404);
    // Nothing moved.
    expect(await stockOf(p.productid)).toBe(9);
  });

  it('does not oversell: refuses an edit beyond available stock, leaving stock untouched', async () => {
    const { p, orderid } = await place(1, 20);
    const a = await makeUser('admin', false);
    const before = await stockOf(p.productid);
    const res = await edit(orderid, [{ productid: p.productid, quantity: 99 }], a.token);
    expect(res.status).toBe(409);
    expect(await stockOf(p.productid)).toBe(before);
    // The order keeps its original line.
    expect(Number((await orderRow(orderid)).order.subtotal)).toBe(20);
  });

  it('is admin-only', async () => {
    const { u, p, orderid } = await place();
    expect((await edit(orderid, [{ productid: p.productid, quantity: 2 }], u.token)).status).toBe(403);
  });
});
