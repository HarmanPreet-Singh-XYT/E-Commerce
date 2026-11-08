import request from 'supertest';
import { withTransaction } from '../data/DB';
import { restoreGiftCard } from '../lib/giftcards';
import { beforeEach, describe, expect, it } from 'vitest';
import { setIntentStatus, store } from './fakeStripe';
import { api, app, db, giftBalance, makeGiftCard, makeProduct, makeUser, orderRow, resetData } from './helpers';

beforeEach(resetData);

const cod = (u: { userid: number }, p: object, extra: object = {}) => api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p, ...extra });
const intent = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) =>
  api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid, ...extra });
const payByCard = async (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) => {
  const res = await intent(u, p, extra);
  expect(res.status).toBe(200);
  const id = [...store.intents.keys()].pop()!;
  setIntentStatus(id, 'succeeded');
  return api.post('/api/card/create-order', { userid: u.userid, ...p, paymentid: id });
};

describe('gift card lookup', () => {
  it('shows the balance of a usable card', async () => {
    const u = await makeUser(); const g = await makeGiftCard(30);
    const res = await api.post('/api/coupon/gift-card', { code: g.code.toLowerCase() }, u.token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: g.code, balance: 30 });
  });
  it.each([
    ['unknown', async () => 'NOPE-0000'],
    ['disabled', async () => (await makeGiftCard(30, { status: 'Disabled' })).code],
    ['expired', async () => (await makeGiftCard(30, { expiry: '2020-01-01' })).code],
    ['empty', async () => (await makeGiftCard(0)).code],
    ['other currency', async () => (await makeGiftCard(30, { currency: 'eur' })).code],
  ])('refuses %s cards with 422', async (_l, code) => {
    const u = await makeUser();
    const res = await api.post('/api/coupon/gift-card', { code: await code() }, u.token);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('GIFT_CARD_INVALID');
  });
  it('needs a signed-in customer', async () => {
    const g = await makeGiftCard(30);
    expect((await api.post('/api/coupon/gift-card', { code: g.code })).status).toBe(401);
  });
});

describe('paying with a gift card', () => {
  it('a card smaller than the order is spent in full and the rest is still due (cash on delivery)', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const res = await cod(u, p, { giftCardCode: g.code });
    expect(res.status).toBe(200);
    const { order, payment } = await orderRow(res.body.orderid);
    expect(Number(order.totalamount)).toBe(70);       // 50 + 5 shipping + 15 COD fee
    expect(Number(order.gift_card_amount)).toBe(20);
    expect(Number(payment.amount)).toBe(50);          // what is left to collect
    expect(await giftBalance(g.cardid)).toBe(0);
  });

  it('a bigger card only loses what the order needs', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(100);
    const res = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    expect(res.status).toBe(200);
    const { order, payment } = await orderRow(res.body.orderid);
    expect(Number(order.totalamount)).toBe(55);       // no COD fee when nothing is collected
    expect(Number(order.gift_card_amount)).toBe(55);
    expect(payment).toMatchObject({ paymentmethod: 'Gift Card', paymentstatus: 'Confirmed' });
    expect(Number(payment.amount)).toBe(0);
    expect(await giftBalance(g.cardid)).toBe(45);
  });

  it('gift-only is refused when the balance does not cover the order, and nothing changes', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50, stock: 3 }); const g = await makeGiftCard(20);
    const res = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    expect(res.status).toBe(422);
    expect(await giftBalance(g.cardid)).toBe(20);
    expect((await db.query(`SELECT COUNT(*)::int n FROM orders`)).rows[0].n).toBe(0);
  });

  it('cash on delivery for an order the gift card fully covers is refused (no zero-value COD order)', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(500);
    const res = await cod(u, p, { giftCardCode: g.code });
    expect(res.status).toBe(422);
    expect(await giftBalance(g.cardid)).toBe(500);
    expect((await db.query(`SELECT COUNT(*)::int n FROM orders`)).rows[0].n).toBe(0);
  });

  it('gift-only without a card is refused', async () => {
    const u = await makeUser(); const p = await makeProduct();
    expect((await cod(u, p, { giftOnly: true })).status).toBe(422);
  });

  it('card payment charges only what the gift card leaves', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const res = await payByCard(u, p, { giftCardCode: g.code });
    expect(res.status).toBe(200);
    expect([...store.intents.values()][0].amount).toBe(3500); // 55 - 20
    const { order, payment } = await orderRow(res.body.orderid);
    expect(Number(order.totalamount)).toBe(55);
    expect(Number(payment.amount)).toBe(35);
    expect(await giftBalance(g.cardid)).toBe(0);
  });

  it('never leaves a card charge below the processor minimum', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(54.8);
    const res = await intent(u, p, { giftCardCode: g.code });
    expect(res.status).toBe(200);
    expect([...store.intents.values()][0].amount).toBeGreaterThanOrEqual(50);
  });

  it('a card that covers everything cannot start a card payment', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(500);
    const res = await intent(u, p, { giftCardCode: g.code });
    expect(res.status).toBe(422);
    expect(store.intents.size).toBe(0);
  });

  it('two checkouts cannot both spend the same balance', async () => {
    const a = await makeUser(); const b = await makeUser();
    const p = await makeProduct({ price: 50, stock: 5 }); const g = await makeGiftCard(55);
    const [r1, r2] = await Promise.all([
      cod(a, p, { giftCardCode: g.code, giftOnly: true }), cod(b, p, { giftCardCode: g.code, giftOnly: true }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 422]);
    expect(await giftBalance(g.cardid)).toBe(0);
  });

  it('a stale card paid for after the balance was spent elsewhere refunds nothing wrongly and fails cleanly', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    expect((await intent(u, p, { giftCardCode: g.code })).status).toBe(200);
    const id = [...store.intents.keys()][0];
    await db.query(`UPDATE giftcards SET balance = 0 WHERE cardid = $1`, [g.cardid]);
    setIntentStatus(id, 'succeeded');
    const res = await api.post('/api/card/create-order', { userid: u.userid, ...p, paymentid: id });
    expect(res.status).not.toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int n FROM orders`)).rows[0].n).toBe(0);
    expect(await giftBalance(g.cardid)).toBe(0);
  });
});

describe('gift card money comes back exactly once', () => {
  it('on cancellation', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(100);
    const { body } = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    expect(await giftBalance(g.cardid)).toBe(45);
    expect((await api.post('/api/user/orders/cancel', { userIDToken: u.token, orderID: body.orderid }, u.token)).status).toBe(200);
    expect(await giftBalance(g.cardid)).toBe(100);
    const { payment } = await orderRow(body.orderid);
    expect(payment.paymentstatus).toBe('Refunded');
  });

  it('on a full admin refund, and not again on a second attempt', async () => {
    const u = await makeUser(); const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(100);
    const { body } = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    expect((await api.post(`/api/admin/orders/${body.orderid}/refund`, {}, admin.token)).status).toBe(200);
    expect(await giftBalance(g.cardid)).toBe(100);
    expect((await api.post(`/api/admin/orders/${body.orderid}/refund`, {}, admin.token)).status).toBeGreaterThanOrEqual(400);
    expect(await giftBalance(g.cardid)).toBe(100);
  });

  it('on cancelling a part-gift, part-card order: card refunded and gift restored', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const paid = await payByCard(u, p, { giftCardCode: g.code });
    expect((await api.post('/api/user/orders/cancel', { userIDToken: u.token, orderID: paid.body.orderid }, u.token)).status).toBe(200);
    expect(await giftBalance(g.cardid)).toBe(20);
    const { payment } = await orderRow(paid.body.orderid);
    expect(Number(payment.refunded_amount)).toBe(35);
  });

  it('is not given back twice if cancellation is attempted again', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(100);
    const { body } = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    await api.post('/api/user/orders/cancel', { userIDToken: u.token, orderID: body.orderid }, u.token);
    await api.post('/api/user/orders/cancel', { userIDToken: u.token, orderID: body.orderid }, u.token);
    expect(await giftBalance(g.cardid)).toBe(100);
  });
});

describe('restoring more than once or on other paths', () => {
  it('restoreGiftCard itself is exactly-once, however often it is called', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(100);
    const { body } = await cod(u, p, { giftCardCode: g.code, giftOnly: true });
    const again = () => withTransaction(c => restoreGiftCard(c, body.orderid));
    expect(await again()).toBe(55);
    expect(await again()).toBe(0);
    expect(await giftBalance(g.cardid)).toBe(100);
  });

  it('a full admin refund of a part-gift card order refunds the card and restores the gift', async () => {
    const u = await makeUser(); const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const paid = await payByCard(u, p, { giftCardCode: g.code });
    expect((await api.post(`/api/admin/orders/${paid.body.orderid}/refund`, {}, admin.token)).status).toBe(200);
    expect(await giftBalance(g.cardid)).toBe(20);
    const { payment } = await orderRow(paid.body.orderid);
    expect(Number(payment.refunded_amount)).toBe(35);
  });

  it('a payment that fails after the order was opened gives the gift card money back', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    await intent(u, p, { giftCardCode: g.code });
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'processing');
    const res = await api.post('/api/card/create-order', { userid: u.userid, ...p, paymentid: id });
    expect(res.status).toBe(200);
    expect(await giftBalance(g.cardid)).toBe(0);
    const { signedEvent } = await import('./fakeStripe');
    const e = signedEvent('payment_intent.payment_failed', { id, status: 'requires_payment_method' });
    await request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('content-type', 'application/json').send(e.payload);
    expect(await giftBalance(g.cardid)).toBe(20);
  });
});

describe('refunds made in the Stripe dashboard', () => {
  it('a full dashboard refund restores the gift card; a partial one does not', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const paid = await payByCard(u, p, { giftCardCode: g.code });
    const id = [...store.intents.keys()][0];
    const { signedEvent } = await import('./fakeStripe');
    const hook = (refunded: number) => {
      const e = signedEvent('charge.refunded', { id: 'ch_g', payment_intent: id, amount: 3500, amount_refunded: refunded });
      return request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('content-type', 'application/json').send(e.payload);
    };
    await hook(1000);
    expect(await giftBalance(g.cardid)).toBe(0);
    await hook(3500);
    expect(await giftBalance(g.cardid)).toBe(20);
    await hook(3500);
    expect(await giftBalance(g.cardid)).toBe(20);
    expect((await orderRow(paid.body.orderid)).order.orderstatus).toBe('Refunded');
  });
});

describe('quote', () => {
  it('shows the gift card line and what is left to pay', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const res = await api.post('/api/checkout/quote', { userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, method: 'card', giftCardCode: g.code }, u.token);
    expect(res.status).toBe(200);
    expect(res.body.pricing).toMatchObject({ total: 55, giftCard: 20, due: 35 });
    expect(res.body.giftCard).toEqual({ code: g.code, amount: 20 });
  });
  it('quoting does not spend the card', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    await api.post('/api/checkout/quote', { userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, method: 'card', giftCardCode: g.code }, u.token);
    expect(await giftBalance(g.cardid)).toBe(20);
  });
});

describe('admin gift cards', () => {
  it('issues a card with a generated code that can then be spent', async () => {
    const admin = await makeUser('admin', false); const u = await makeUser(); const p = await makeProduct({ price: 50 });
    const made = await api.post('/api/admin/gift-cards', { name: 'Birthday', amount: 100 }, admin.token);
    expect(made.status).toBe(201);
    expect(made.body.code).toMatch(/^GC-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await db.query(`UPDATE giftcards SET cardcode = 'TGC-' || cardcode WHERE cardid = $1`, [made.body.cardid]);
    const code = 'TGC-' + made.body.code;
    expect((await cod(u, p, { giftCardCode: code, giftOnly: true })).status).toBe(200);
    expect(await giftBalance(made.body.cardid)).toBe(45);
    const list = await api.get('/api/admin/gift-cards', admin.token);
    expect(list.body.giftCards.find((g: any) => g.cardid === made.body.cardid)).toMatchObject({ status: 'Active', spent: '55.00' });
  });
  it('disabling a card stops it being spent; enabling brings it back', async () => {
    const admin = await makeUser('admin', false); const u = await makeUser(); const g = await makeGiftCard(30);
    expect((await api.patch(`/api/admin/gift-cards/${g.cardid}`, { active: false }, admin.token)).status).toBe(200);
    expect((await api.post('/api/coupon/gift-card', { code: g.code }, u.token)).status).toBe(422);
    await api.patch(`/api/admin/gift-cards/${g.cardid}`, { active: true }, admin.token);
    expect((await api.post('/api/coupon/gift-card', { code: g.code }, u.token)).status).toBe(200);
  });
  it.each([[{ amount: 0 }], [{ amount: 99999 }], [{ amount: 10, expiresOn: '2020-01-01' }], [{ amount: 10, recipientEmail: 'nope' }]])('refuses bad input %j', async body => {
    const admin = await makeUser('admin', false);
    expect((await api.post('/api/admin/gift-cards', body, admin.token)).status).toBe(400);
  });
  it('is admin only', async () => {
    const u = await makeUser();
    expect((await api.post('/api/admin/gift-cards', { amount: 10 }, u.token)).status).toBe(403);
    expect((await api.get('/api/admin/gift-cards', u.token)).status).toBe(403);
  });
  it('shows on the invoice and the order detail', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 50 }); const g = await makeGiftCard(20);
    const { body } = await cod(u, p, { giftCardCode: g.code });
    const { loadInvoice } = await import('../lib/invoice');
    expect((await loadInvoice(db as any, body.orderid))!.giftCard).toBe(20);
    const detail = await api.get(`/api/user/order-detail/${body.orderid}`, u.token);
    expect(JSON.stringify(detail.body)).toContain('gift_card_amount');
  });
});
