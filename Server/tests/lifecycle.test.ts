import { beforeEach, describe, expect, it } from 'vitest';
import { setIntentStatus, store } from './fakeStripe';
import { api, db, emailsSent, flushEmails, makeCoupon, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';

beforeEach(resetData);

const setup = async (method: 'cod' | 'card' = 'cod', price = 50, extra: object = {}) => {
  const customer = await makeUser();
  const admin = await makeUser('admin', false);
  const p = await makeProduct({ price, stock: 10 });
  let orderid: number;
  if (method === 'cod') {
    orderid = (await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...p, ...extra })).body.orderid;
  } else {
    await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: customer.userid, colorID: p.colorid, sizeID: p.sizeid, ...extra });
    const id = [...store.intents.keys()].pop()!;
    setIntentStatus(id, 'succeeded');
    orderid = (await api.post('/api/card/create-order', { userid: customer.userid, ...p, paymentid: id })).body.orderid;
  }
  return { customer, admin, p, orderid };
};
const setStatus = (admin: { token: string }, orderid: number, status: string, extra: object = {}) =>
  api.patch(`/api/admin/orders/${orderid}/status`, { status, ...extra }, admin.token);

describe('order lifecycle (admin)', () => {
  it('walks Confirmed -> Processing -> Shipped -> Delivered, recording history and emailing', async () => {
    const { admin, orderid } = await setup();
    expect((await setStatus(admin, orderid, 'Processing')).status).toBe(200);
    expect((await setStatus(admin, orderid, 'Shipped', { trackingnumber: 'TRK12345' })).status).toBe(200);
    expect((await setStatus(admin, orderid, 'Delivered')).status).toBe(200);

    const { order } = await orderRow(orderid);
    expect(order.orderstatus).toBe('Delivered');
    expect(order.delivered_at).not.toBeNull();
    const ship = (await db.query(`SELECT trackingnumber, shippedat FROM shipping WHERE orderid = $1`, [orderid])).rows[0];
    expect(ship.trackingnumber).toBe('TRK12345');
    expect(ship.shippedat).not.toBeNull();

    const hist = await db.query(`SELECT status, changed_by FROM order_status_history WHERE orderid = $1 ORDER BY historyid`, [orderid]);
    expect(hist.rows.map(r => r.status)).toEqual(['Confirmed', 'Processing', 'Shipped', 'Delivered']);
    expect(hist.rows[3].changed_by).toBe(admin.userid);

    await flushEmails();
    expect((await emailsSent()).map(e => e.template)).toEqual(['order_confirmation', 'order_shipped', 'order_delivered']);
  });

  it('marks a cash-on-delivery payment as collected when delivered', async () => {
    const { admin, orderid } = await setup('cod');
    expect((await orderRow(orderid)).payment.paymentstatus).toBe('Pending');
    await setStatus(admin, orderid, 'Shipped');
    await setStatus(admin, orderid, 'Delivered');
    expect((await orderRow(orderid)).payment.paymentstatus).toBe('Confirmed');
  });

  it.each([
    ['Confirmed', 'Delivered'],
    ['Confirmed', 'Confirmed'],
  ])('rejects the illegal move %s -> %s', async (_from, to) => {
    const { admin, orderid } = await setup();
    const res = await setStatus(admin, orderid, to);
    expect([400, 409]).toContain(res.status);
    expect((await orderRow(orderid)).order.orderstatus).toBe('Confirmed');
  });

  it('treats Delivered and Cancelled as terminal', async () => {
    const { admin, orderid } = await setup();
    await setStatus(admin, orderid, 'Shipped');
    await setStatus(admin, orderid, 'Delivered');
    expect((await setStatus(admin, orderid, 'Processing')).status).toBe(409);
    expect((await setStatus(admin, orderid, 'Cancelled')).status).toBe(409);
  });

  it('404s for an unknown order', async () => {
    const { admin } = await setup();
    expect((await setStatus(admin, 99999, 'Processing')).status).toBe(404);
  });

  it('emails the tracking number when shipped (with a working transport)', async () => {
    const { setTransport } = await import('../lib/mailer');
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);
    const { admin, orderid, customer } = await setup();
    await setStatus(admin, orderid, 'Shipped', { trackingnumber: 'TRK-SHIP-1' });
    await flushEmails();
    const shipped = sent.find(m => /shipped/i.test(m.subject));
    expect(shipped.to).toBe(customer.email);
    expect(shipped.html).toContain('TRK-SHIP-1');
    expect((await emailsSent()).every(e => e.status === 'sent')).toBe(true);
  });
});

describe('cancellation', () => {
  it('lets a customer cancel their COD order: restocks, releases the coupon, records history', async () => {
    const c = await makeCoupon({ pct: 10 });
    const { customer, p, orderid } = await setup('cod', 50, { couponCode: c.code });
    expect(await stockOf(p.productid)).toBe(9);

    const res = await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid });
    expect(res.status).toBe(200);
    const { order, payment } = await orderRow(orderid);
    expect(order.orderstatus).toBe('Cancelled');
    expect(order.cancelled_at).not.toBeNull();
    expect(payment.paymentstatus).toBe('Cancelled');
    expect(await stockOf(p.productid)).toBe(10);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(0);
    await flushEmails();
    expect((await emailsSent()).map(e => e.template)).toContain('order_cancelled');
  });

  it('refunds a paid card order in full on cancellation', async () => {
    const { customer, p, orderid } = await setup('card', 50);
    expect((await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid })).status).toBe(200);
    const { order, payment } = await orderRow(orderid);
    expect(order.orderstatus).toBe('Cancelled');
    expect(payment.paymentstatus).toBe('Refunded');
    expect(Number(payment.refunded_amount)).toBe(55);
    expect(store.refunds).toEqual([{ payment_intent: payment.paymentgateway_id, amount: 5500 }]);
    expect(await stockOf(p.productid)).toBe(10);
    await flushEmails();
    expect((await emailsSent()).map(e => e.template)).toEqual(expect.arrayContaining(['order_cancelled', 'refund_issued']));
  });

  it('changes nothing if Stripe refuses the refund', async () => {
    const { customer, p, orderid } = await setup('card');
    store.failRefunds = true;
    const res = await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid });
    expect(res.status).toBe(500);
    expect((await orderRow(orderid)).order.orderstatus).toBe('Confirmed');
    expect(await stockOf(p.productid)).toBe(9);
  });

  it("will not cancel someone else's order, or an unauthenticated one", async () => {
    const { orderid } = await setup();
    const stranger = await makeUser();
    expect((await api.post('/api/user/orders/cancel', { userIDToken: stranger.token, orderID: orderid })).status).toBe(404);
    expect((await api.post('/api/user/orders/cancel', { userIDToken: 'garbage', orderID: orderid })).status).toBe(401);
    expect((await orderRow(orderid)).order.orderstatus).toBe('Confirmed');
  });

  it('will not cancel once shipped', async () => {
    const { customer, admin, orderid } = await setup();
    await setStatus(admin, orderid, 'Shipped');
    const res = await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid });
    expect(res.status).toBe(409);
  });

  it('cannot be cancelled twice (stock restored once)', async () => {
    const { customer, p, orderid } = await setup();
    await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid });
    const again = await api.post('/api/user/orders/cancel', { userIDToken: customer.token, orderID: orderid });
    expect(again.status).toBe(409);
    expect(await stockOf(p.productid)).toBe(10);
  });
});

describe('refunds (admin)', () => {
  it('supports a partial refund then the remainder, tracking totals', async () => {
    const { admin, orderid } = await setup('card', 50); // total 55
    const part = await api.post(`/api/admin/orders/${orderid}/refund`, { amount: 20 }, admin.token);
    expect(part.status).toBe(200);
    expect(part.body).toEqual({ refunded: 20, full: false });
    let r = await orderRow(orderid);
    expect(r.payment.paymentstatus).toBe('Partially Refunded');
    expect(r.order.orderstatus).toBe('Confirmed');

    const rest = await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token);
    expect(rest.body).toEqual({ refunded: 35, full: true });
    r = await orderRow(orderid);
    expect(r.payment.paymentstatus).toBe('Refunded');
    expect(r.order.orderstatus).toBe('Refunded');
    expect(Number(r.payment.refunded_amount)).toBe(55);
    expect(store.refunds.map(x => x.amount)).toEqual([2000, 3500]);
  });

  it('cancelling after a partial refund refunds only what is still owed', async () => {
    const { admin, customer, orderid, p } = await setup('card', 50); // total 55
    expect((await api.post(`/api/admin/orders/${orderid}/refund`, { amount: 20 }, admin.token)).status).toBe(200);
    const res = await api.post('/api/user/orders/cancel', { orderID: orderid }, customer.token);
    expect(res.status).toBe(200);
    expect(store.refunds.map(x => x.amount)).toEqual([2000, 3500]);
    const r = await orderRow(orderid);
    expect(r.order.orderstatus).toBe('Cancelled');
    expect(r.payment.paymentstatus).toBe('Refunded');
    expect(Number(r.payment.refunded_amount)).toBe(55);
    expect(await stockOf(p.productid)).toBe(10);
  });

  it('refuses to refund more than was paid, or a non-positive amount', async () => {
    const { admin, orderid } = await setup('card', 50);
    expect((await api.post(`/api/admin/orders/${orderid}/refund`, { amount: 55.01 }, admin.token)).status).toBe(409);
    expect((await api.post(`/api/admin/orders/${orderid}/refund`, { amount: 0 }, admin.token)).status).toBe(400);
    expect((await api.post(`/api/admin/orders/${orderid}/refund`, { amount: -5 }, admin.token)).status).toBe(400);
    expect(store.refunds).toHaveLength(0);
  });

  it('cannot refund twice', async () => {
    const { admin, orderid } = await setup('card');
    await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token);
    const again = await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token);
    expect(again.status).toBe(409);
    expect(store.refunds).toHaveLength(1);
  });

  it('cannot refund an order that was never paid (COD not yet delivered)', async () => {
    const { admin, orderid } = await setup('cod');
    expect((await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token)).status).toBe(409);
  });

  it('refunds a delivered COD order in the books without calling Stripe', async () => {
    const { admin, orderid } = await setup('cod');
    await setStatus(admin, orderid, 'Shipped');
    await setStatus(admin, orderid, 'Delivered');
    const res = await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token);
    expect(res.status).toBe(200);
    expect(store.refunds).toHaveLength(0);
    expect((await orderRow(orderid)).order.orderstatus).toBe('Refunded');
  });

  it('leaves the books untouched if Stripe rejects the refund', async () => {
    const { admin, orderid } = await setup('card');
    store.failRefunds = true;
    const res = await api.post(`/api/admin/orders/${orderid}/refund`, {}, admin.token);
    expect(res.status).toBe(500);
    const r = await orderRow(orderid);
    expect(r.payment.paymentstatus).toBe('Confirmed');
    expect(Number(r.payment.refunded_amount)).toBe(0);
  });
});
