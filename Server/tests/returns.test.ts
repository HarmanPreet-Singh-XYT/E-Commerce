import { beforeEach, describe, expect, it } from 'vitest';
import { setIntentStatus, store } from './fakeStripe';
import { api, db, emailsSent, flushEmails, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';

beforeEach(resetData);

const deliveredOrder = async (method: 'card' | 'cod' = 'card') => {
  const customer = await makeUser();
  const admin = await makeUser('admin', false);
  const p = await makeProduct({ price: 50, stock: 10 });
  let orderid: number;
  if (method === 'card') {
    await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: customer.userid, colorID: p.colorid, sizeID: p.sizeid });
    const id = [...store.intents.keys()].pop()!;
    setIntentStatus(id, 'succeeded');
    orderid = (await api.post('/api/card/create-order', { userid: customer.userid, ...p, paymentid: id })).body.orderid;
  } else {
    orderid = (await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...p })).body.orderid;
  }
  await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Shipped' }, admin.token);
  await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Delivered' }, admin.token);
  return { customer, admin, p, orderid };
};
const requestReturn = (c: { token: string }, orderID: number, reason = 'Item arrived damaged') =>
  api.post('/api/user/returns', { userIDToken: c.token, orderID, reason });

describe('returns', () => {
  it('runs the full flow: request -> approve -> receive -> refund (restocks and refunds via Stripe)', async () => {
    const { customer, admin, p, orderid } = await deliveredOrder('card');
    expect(await stockOf(p.productid)).toBe(9);

    const req = await requestReturn(customer, orderid);
    expect(req.status).toBe(201);
    const rid = req.body.returnid;

    for (const status of ['Approved', 'Received', 'Refunded']) {
      const res = await api.patch(`/api/admin/returns/${rid}`, { status, note: `moved to ${status}` }, admin.token);
      expect(res.status, status).toBe(200);
    }
    const { order, payment } = await orderRow(orderid);
    expect(order.orderstatus).toBe('Refunded');
    expect(payment.paymentstatus).toBe('Refunded');
    expect(store.refunds).toEqual([{ payment_intent: payment.paymentgateway_id, amount: 5500 }]);
    expect(await stockOf(p.productid)).toBe(10);

    const mine = await api.post('/api/user/returns/list', { userIDToken: customer.token });
    expect(mine.body.data).toMatchObject([{ returnid: rid, status: 'Refunded', admin_note: 'moved to Refunded' }]);
    await flushEmails();
    const templates = (await emailsSent()).map(e => e.template);
    expect(templates.filter(t => t === 'return_update')).toHaveLength(4);
    expect(templates).toContain('refund_issued');
  });

  it('only allows returns on delivered orders', async () => {
    const customer = await makeUser();
    const p = await makeProduct();
    const o = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...p });
    const res = await requestReturn(customer, o.body.orderid);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/delivered/i);
  });

  it('enforces the return window', async () => {
    const { customer, orderid } = await deliveredOrder('cod');
    await db.query(`UPDATE orders SET delivered_at = now() - interval '31 days' WHERE orderid = $1`, [orderid]);
    const res = await requestReturn(customer, orderid);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/window/i);
  });

  it('allows only one open return per order, and a new one after rejection', async () => {
    const { customer, admin, orderid } = await deliveredOrder('cod');
    const first = await requestReturn(customer, orderid);
    expect((await requestReturn(customer, orderid)).status).toBe(409);
    await api.patch(`/api/admin/returns/${first.body.returnid}`, { status: 'Rejected', note: 'Used item' }, admin.token);
    expect((await requestReturn(customer, orderid)).status).toBe(201);
  });

  it("will not let a customer return someone else's order", async () => {
    const { orderid } = await deliveredOrder('cod');
    const stranger = await makeUser();
    expect((await requestReturn(stranger, orderid)).status).toBe(404);
  });

  it('requires a meaningful reason', async () => {
    const { customer, orderid } = await deliveredOrder('cod');
    expect((await requestReturn(customer, orderid, 'no')).status).toBe(400);
  });

  it('enforces the return state machine (cannot jump straight to Refunded)', async () => {
    const { customer, admin, orderid } = await deliveredOrder('card');
    const { body } = await requestReturn(customer, orderid);
    const res = await api.patch(`/api/admin/returns/${body.returnid}`, { status: 'Refunded' }, admin.token);
    expect(res.status).toBe(409);
    expect(store.refunds).toHaveLength(0);
    expect((await orderRow(orderid)).order.orderstatus).toBe('Delivered');
  });

  it('keeps the return open if the Stripe refund fails, so it can be retried', async () => {
    const { customer, admin, p, orderid } = await deliveredOrder('card');
    const { body } = await requestReturn(customer, orderid);
    await api.patch(`/api/admin/returns/${body.returnid}`, { status: 'Approved' }, admin.token);
    await api.patch(`/api/admin/returns/${body.returnid}`, { status: 'Received' }, admin.token);

    store.failRefunds = true;
    expect((await api.patch(`/api/admin/returns/${body.returnid}`, { status: 'Refunded' }, admin.token)).status).toBe(500);
    expect((await db.query(`SELECT status FROM return_requests WHERE returnid = $1`, [body.returnid])).rows[0].status).toBe('Received');
    expect(await stockOf(p.productid)).toBe(9);

    store.failRefunds = false;
    expect((await api.patch(`/api/admin/returns/${body.returnid}`, { status: 'Refunded' }, admin.token)).status).toBe(200);
    expect(await stockOf(p.productid)).toBe(10);
  });
});
