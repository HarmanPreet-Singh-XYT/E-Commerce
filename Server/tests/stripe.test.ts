import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeStripe, setIntentStatus, signedEvent, store } from './fakeStripe';
import { addToCart, api, app, db, emailsSent, flushEmails, makeCoupon, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';

beforeEach(resetData);

describe('test harness', () => {
  it('uses the fake Stripe client, never the real API', async () => {
    // Guards against a stale compiled .js shadowing the mocked module, which would send real requests to Stripe.
    const { getStripe } = await import('../lib/stripeClient');
    expect(getStripe()).toBe(fakeStripe);
  });
});

type Prod = Awaited<ReturnType<typeof makeProduct>>;

const startProductIntent = (u: { userid: number }, p: Prod, extra: object = {}) =>
  api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid, ...extra });

const webhook = (type: string, object: Record<string, unknown>, id?: string) => {
  const e = signedEvent(type, object, id);
  return request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('content-type', 'application/json').send(e.payload);
};

const browserCallback = (u: { userid: number }, p: Prod, intentId: string) =>
  api.post('/api/card/create-order', {
    userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, paymentid: intentId, paymentStatus: 'Succeeded',
  });

describe('PaymentIntent creation', () => {
  it('charges the server-computed amount (item + shipping), never a client-supplied one', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 42.5 });
    const res = await startProductIntent(u, p, { amount: 1, price: 1 });
    expect(res.status).toBe(200);
    expect(res.body.clientSecret).toMatch(/_secret$/);
    const intent = [...store.intents.values()][0];
    expect(intent.amount).toBe(4750); // 42.50 + 5.00 in cents
    expect(res.body.pricing.total).toBe(47.5);
  });

  it('includes tax and coupon discounts in the charged amount', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    const u = await makeUser();
    const p = await makeProduct({ price: 100 });
    const c = await makeCoupon({ pct: 20 });
    await startProductIntent(u, p, { couponCode: c.code });
    // 100 - 20 = 80 taxable; tax 8; shipping 5
    expect([...store.intents.values()][0].amount).toBe(9300);
  });

  it('refuses to start a payment for out-of-stock items', async () => {
    const u = await makeUser();
    const p = await makeProduct({ stock: 0 });
    const res = await startProductIntent(u, p);
    expect(res.status).toBe(409);
    expect(fakeStripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it('prices a whole cart for a cart intent', async () => {
    const u = await makeUser();
    const a = await makeProduct({ price: 10 });
    const b = await makeProduct({ price: 15 });
    await addToCart(u.userid, a, 3);
    await addToCart(u.userid, b, 1);
    const res = await api.post('/api/create/cart-payment/create-payment-intent', { userID: u.userid });
    expect(res.status).toBe(200);
    expect([...store.intents.values()][0].amount).toBe(5000); // 30 + 15 + 5
  });
});

describe('browser callback (/card/create-order)', () => {
  it('trusts Stripe, not the browser: an unpaid intent cannot create an order even if the browser says "Succeeded"', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const { body } = await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    expect(body.clientSecret).toBeTruthy();

    const res = await browserCallback(u, p, id); // intent is still requires_payment_method
    expect(res.status).toBe(402);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
    expect(await stockOf(p.productid)).toBe(10);
  });

  it('creates a paid order once Stripe reports success, and decrements stock', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');

    const res = await browserCallback(u, p, id);
    expect(res.status).toBe(200);
    const { order, payment } = await orderRow(res.body.orderid);
    expect(order.orderstatus).toBe('Confirmed');
    expect(Number(order.totalamount)).toBe(55);
    expect(payment).toMatchObject({ paymentmethod: 'Card', paymentstatus: 'Confirmed', paymentgateway_id: id });
    expect(await stockOf(p.productid)).toBe(9);
    expect((await api.get(`/api/orders/status/${res.body.orderid}`, u.token)).status).toBe(200);
  });

  it('is idempotent: repeated callbacks return the same order', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const a = await browserCallback(u, p, id);
    const b = await browserCallback(u, p, id);
    expect(b.body.orderid).toBe(a.body.orderid);
    expect(await stockOf(p.productid)).toBe(9);
  });

  it('records a processing payment as pending (402 on the status endpoint) until the webhook confirms it', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'processing');
    const res = await browserCallback(u, p, id);
    expect(res.status).toBe(200);
    expect((await orderRow(res.body.orderid)).payment.paymentstatus).toBe('Pending');
    expect((await api.get(`/api/orders/status/${res.body.orderid}`, u.token)).status).toBe(402);

    setIntentStatus(id, 'succeeded');
    const hook = await webhook('payment_intent.succeeded', { id, amount: store.intents.get(id)!.amount, status: 'succeeded' });
    expect(hook.status).toBe(200);
    expect((await orderRow(res.body.orderid)).payment.paymentstatus).toBe('Confirmed');
    expect((await api.get(`/api/orders/status/${res.body.orderid}`, u.token)).status).toBe(200);
  });

  it("refuses to fulfil another customer's payment", async () => {
    const owner = await makeUser();
    const thief = await makeUser();
    const p = await makeProduct();
    await startProductIntent(owner, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const res = await browserCallback(thief, p, id);
    expect(res.status).toBe(403);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
  });

  it('rejects an intent whose paid amount differs from the snapshotted total', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    store.intents.get(id)!.amount = 100; // tampered / mismatched
    setIntentStatus(id, 'succeeded');
    const res = await browserCallback(u, p, id);
    expect(res.status).toBe(402);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
  });

  it('cart payment: one order for the cart, cart cleared, coupon consumed', async () => {
    const u = await makeUser();
    const a = await makeProduct({ price: 10 });
    const b = await makeProduct({ price: 20 });
    await addToCart(u.userid, a, 1);
    await addToCart(u.userid, b, 2);
    const c = await makeCoupon({ pct: 10 });
    await api.post('/api/create/cart-payment/create-payment-intent', { userID: u.userid, couponCode: c.code });
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    // Cart changes after the intent was made must not affect what was paid for.
    await db.query(`DELETE FROM cartitems WHERE userid = $1 AND productid = $2`, [u.userid, a.productid]);

    const res = await api.post('/api/cart-card/create-order', { userID: u.userid, paymentid: id, paymentstatus: 'Succeeded' });
    expect(res.status).toBe(200);
    const { order } = await orderRow(res.body.orderid);
    expect(Number(order.totalamount)).toBe(50 - 5 + 5); // 50 subtotal, 5 discount, 5 shipping
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orderitems WHERE orderid = $1`, [res.body.orderid])).rows[0].n).toBe(2);
    expect(await stockOf(a.productid)).toBe(9);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(1);
  });
});

describe('Stripe webhook', () => {
  it('rejects a bad signature, a missing signature and a tampered body', async () => {
    const e = signedEvent('payment_intent.succeeded', { id: 'pi_x' });
    const bad = await request(app).post('/api/webhooks/stripe').set('stripe-signature', 't=1,v1=deadbeef').set('content-type', 'application/json').send(e.payload);
    expect(bad.status).toBe(400);
    const none = await request(app).post('/api/webhooks/stripe').set('content-type', 'application/json').send(e.payload);
    expect(none.status).toBe(400);
    const tampered = await request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('content-type', 'application/json').send(e.payload.replace('pi_x', 'pi_y'));
    expect(tampered.status).toBe(400);
  });

  it('does not require the x-api-secret header (Stripe cannot send it)', async () => {
    const res = await webhook('customer.created', { id: 'cus_1' });
    expect(res.status).toBe(200);
  });

  it('creates the order even if the customer closed the tab before the browser callback', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');

    const res = await webhook('payment_intent.succeeded', { id, amount: 5500, status: 'succeeded' });
    expect(res.status).toBe(200);
    const orders = await db.query(`SELECT o.orderid, o.orderstatus, p.paymentstatus FROM orders o JOIN payments p USING (orderid)`);
    expect(orders.rows).toEqual([{ orderid: expect.any(Number), orderstatus: 'Confirmed', paymentstatus: 'Confirmed' }]);
    expect(await stockOf(p.productid)).toBe(9);
    await flushEmails();
    expect((await emailsSent()).map(e => e.template)).toEqual(['order_confirmation']);
  });

  it('browser callback and webhook racing each other still yield exactly one order', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');

    const results = await Promise.all([
      browserCallback(u, p, id),
      webhook('payment_intent.succeeded', { id, status: 'succeeded' }),
      browserCallback(u, p, id),
      webhook('payment_intent.succeeded', { id, status: 'succeeded' }),
    ]);
    results.forEach(r => expect(r.status).toBe(200));
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(1);
    expect(await stockOf(p.productid)).toBe(9);
    await flushEmails();
    expect((await emailsSent()).filter(e => e.template === 'order_confirmation')).toHaveLength(1);
  });

  it('ignores a replayed event id', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const first = await webhook('payment_intent.succeeded', { id, status: 'succeeded' }, 'evt_replay');
    const second = await webhook('payment_intent.succeeded', { id, status: 'succeeded' }, 'evt_replay');
    expect(first.body).toEqual({ received: true });
    expect(second.body).toEqual({ received: true, duplicate: true });
  });

  it('acknowledges payments for intents it never created (shared Stripe account)', async () => {
    const res = await webhook('payment_intent.succeeded', { id: 'pi_not_ours', amount: 100, status: 'succeeded' });
    expect(res.status).toBe(200);
  });

  it('returns 500 (so Stripe retries) and does not record the event when handling fails', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    await db.query(`ALTER TABLE orders RENAME TO orders_tmp`); // force a DB failure
    try {
      const res = await webhook('payment_intent.succeeded', { id, status: 'succeeded' }, 'evt_retry');
      expect(res.status).toBe(500);
    } finally {
      await db.query(`ALTER TABLE orders_tmp RENAME TO orders`);
    }
    expect((await db.query(`SELECT 1 FROM stripe_events WHERE event_id = 'evt_retry'`)).rowCount).toBe(0);
    const retry = await webhook('payment_intent.succeeded', { id, status: 'succeeded' }, 'evt_retry');
    expect(retry.status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(1);
  });

  it('fails the order, restores stock and releases the coupon when an async payment fails', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const c = await makeCoupon({ pct: 10 });
    await startProductIntent(u, p, { couponCode: c.code });
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'processing');
    const created = await browserCallback(u, p, id);
    expect(await stockOf(p.productid)).toBe(9);

    const res = await webhook('payment_intent.payment_failed', { id, status: 'requires_payment_method' });
    expect(res.status).toBe(200);
    const { order, payment } = await orderRow(created.body.orderid);
    expect(order.orderstatus).toBe('Failed');
    expect(payment.paymentstatus).toBe('Failed');
    expect(await stockOf(p.productid)).toBe(10);
    expect((await api.get(`/api/orders/status/${created.body.orderid}`, u.token)).status).toBe(400);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(0);
    // ...and the customer can use the coupon again.
    expect((await api.post('/api/coupon/validate', { userid: u.userid, code: c.code, subtotal: 50 })).status).toBe(200);
    await flushEmails();
    expect((await emailsSent()).map(e => e.template)).toContain('payment_failed');
  });

  it('a failure event never downgrades an order that is already paid', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const created = await browserCallback(u, p, id);
    await webhook('payment_intent.payment_failed', { id });
    expect((await orderRow(created.body.orderid)).order.orderstatus).toBe('Confirmed');
    expect(await stockOf(p.productid)).toBe(9);
  });

  it('refunds automatically when the customer paid but the item sold out meanwhile', async () => {
    const u1 = await makeUser();
    const u2 = await makeUser();
    const p = await makeProduct({ stock: 1 });
    await startProductIntent(u1, p);
    await startProductIntent(u2, p); // both pass the stock check at intent time
    const [id1, id2] = [...store.intents.keys()];
    setIntentStatus(id1, 'succeeded');
    setIntentStatus(id2, 'succeeded');

    expect((await webhook('payment_intent.succeeded', { id: id1 })).status).toBe(200);
    const late = await webhook('payment_intent.succeeded', { id: id2 });
    expect(late.status).toBe(200); // acknowledged, not retried forever
    expect(store.refunds).toEqual([{ payment_intent: id2 }]);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(1);
    expect(await stockOf(p.productid)).toBe(0);

    // Through the browser path the customer is told what happened.
    const browser = await browserCallback(u2, p, id2);
    expect(browser.status).toBe(409);
    expect(browser.body.error).toMatch(/refunded/i);
  });

  it('refunds a payment that lands after the order was already cancelled', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'processing');
    const created = await browserCallback(u, p, id);
    expect((await api.post('/api/user/orders/cancel', { userIDToken: u.token, orderID: created.body.orderid })).status).toBe(200);
    expect(store.refunds).toHaveLength(0); // nothing captured yet

    setIntentStatus(id, 'succeeded');
    await webhook('payment_intent.succeeded', { id });
    expect(store.refunds).toEqual([{ payment_intent: id }]);
    expect((await orderRow(created.body.orderid)).payment.paymentstatus).toBe('Refunded');
  });

  it('syncs refunds made in the Stripe dashboard (charge.refunded)', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    await startProductIntent(u, p);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const created = await browserCallback(u, p, id);

    await webhook('charge.refunded', { id: 'ch_1', payment_intent: id, amount: 5500, amount_refunded: 2000 });
    let r = await orderRow(created.body.orderid);
    expect(r.payment).toMatchObject({ paymentstatus: 'Partially Refunded' });
    expect(Number(r.payment.refunded_amount)).toBe(20);
    expect(r.order.orderstatus).toBe('Confirmed');

    await webhook('charge.refunded', { id: 'ch_1', payment_intent: id, amount: 5500, amount_refunded: 5500 });
    r = await orderRow(created.body.orderid);
    expect(r.payment.paymentstatus).toBe('Refunded');
    expect(r.order.orderstatus).toBe('Refunded');
    // A stale, smaller total arriving late must not roll the refund back.
    await webhook('charge.refunded', { id: 'ch_1', payment_intent: id, amount: 5500, amount_refunded: 2000 });
    expect(Number((await orderRow(created.body.orderid)).payment.refunded_amount)).toBe(55);
  });
});
