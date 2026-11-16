import { beforeEach, describe, expect, it } from 'vitest';
import { addToCart, api, db, emailsSent, flushEmails, makeCoupon, makeProduct, makeUser, orderRow, resetData, stockOf } from './helpers';

beforeEach(resetData);

const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) =>
  api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p, ...extra });

describe('API access', () => {
  it('rejects requests without the shared API secret', async () => {
    const res = await (await import('supertest')).default((await import('./helpers')).app).get('/');
    expect(res.status).toBe(401);
  });
});

describe('cash on delivery checkout', () => {
  it('creates a confirmed order, charges item + shipping + COD fee, and decrements stock', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50, stock: 10 });

    const res = await cod(u, p);
    expect(res.status).toBe(200);

    const { order, payment } = await orderRow(res.body.orderid);
    expect(order.orderstatus).toBe('Confirmed');
    expect(Number(order.totalamount)).toBe(70); // 50 + 5 shipping + 15 COD fee
    expect(Number(order.subtotal)).toBe(50);
    expect(payment).toMatchObject({ paymentmethod: 'Payment on Delivery', paymentstatus: 'Pending' });
    expect(await stockOf(p.productid)).toBe(9);

    const sold = (await db.query(`SELECT sold FROM productparams WHERE productid = $1`, [p.productid])).rows[0].sold;
    expect(sold).toBe(1);
    const hist = await db.query(`SELECT status FROM order_status_history WHERE orderid = $1`, [res.body.orderid]);
    expect(hist.rows.map(r => r.status)).toEqual(['Confirmed']);
  });

  it('records the unit price paid, so later price edits do not rewrite history', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    const res = await cod(u, p);
    await db.query(`UPDATE products SET discount = 999 WHERE productid = $1`, [p.productid]);
    const item = (await db.query(`SELECT unit_price FROM orderitems WHERE orderid = $1`, [res.body.orderid])).rows[0];
    expect(Number(item.unit_price)).toBe(50);
  });

  it('sends an order confirmation email (logged as skipped when SMTP is not configured)', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await cod(u, p);
    await flushEmails();
    expect(await emailsSent()).toEqual([{ template: 'order_confirmation', status: 'skipped', recipient: u.email }]);
  });

  it('rejects an order when stock is insufficient and changes nothing', async () => {
    const u = await makeUser();
    const p = await makeProduct({ stock: 1 });
    const res = await cod(u, p, { quantity: 2 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUT_OF_STOCK');
    expect(await stockOf(p.productid)).toBe(1);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
  });

  it('rejects a size marked out of stock', async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizeInStock: false });
    const res = await cod(u, p);
    expect(res.status).toBe(409);
  });

  it('never oversells under concurrent checkouts (5 buyers, 3 units)', async () => {
    const p = await makeProduct({ stock: 3 });
    const users = await Promise.all([1, 2, 3, 4, 5].map(() => makeUser()));
    const results = await Promise.all(users.map(u => cod(u, p)));
    const ok = results.filter(r => r.status === 200).length;
    const soldOut = results.filter(r => r.status === 409).length;
    expect(ok).toBe(3);
    expect(soldOut).toBe(2);
    expect(await stockOf(p.productid)).toBe(0);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(3);
  });

  it('fails cleanly when the customer has no default address', async () => {
    const u = await makeUser('customer', false);
    const p = await makeProduct();
    const res = await cod(u, p);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ADDRESS_MISSING');
    expect(await stockOf(p.productid)).toBe(10);
  });

  it('404s for a product/colour/size combination that does not exist', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const other = await makeProduct();
    const res = await cod(u, { ...p, sizeid: other.sizeid });
    expect(res.status).toBe(404);
  });

  it('validates input', async () => {
    const u = await makeUser();
    const res = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: -1 });
    expect(res.status).toBe(400);
  });
});

describe('coupons', () => {
  it('applies a percentage discount, caps it, and records it on the order', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 100 });
    const c = await makeCoupon({ pct: 50, max: 20 });
    const res = await cod(u, p, { couponCode: c.code });
    expect(res.status).toBe(200);
    const { order } = await orderRow(res.body.orderid);
    expect(Number(order.discount_amount)).toBe(20); // 50% would be 50, capped at 20
    expect(Number(order.totalamount)).toBe(100 - 20 + 5 + 15);
    expect(order.coupon_code).toBe(c.code);
  });

  it('can be used only once per customer', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const c = await makeCoupon();
    expect((await cod(u, p, { couponCode: c.code })).status).toBe(200);
    const again = await cod(u, p, { couponCode: c.code });
    expect(again.status).toBe(422);
    expect(again.body.error).toMatch(/already used/i);
  });

  it('cannot be double-spent by one customer firing two checkouts at once', async () => {
    const u = await makeUser();
    const p = await makeProduct({ stock: 20 });
    const c = await makeCoupon({ pct: 10 });
    const results = await Promise.all([cod(u, p, { couponCode: c.code }), cod(u, p, { couponCode: c.code }), cod(u, p, { couponCode: c.code })]);
    expect(results.filter(r => r.status === 200)).toHaveLength(1);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(1);
    expect(await stockOf(p.productid)).toBe(19);
  });

  it('respects the global usage limit, atomically', async () => {
    const p = await makeProduct({ stock: 20 });
    const c = await makeCoupon({ limit: 2 });
    const users = await Promise.all([1, 2, 3, 4].map(() => makeUser()));
    const results = await Promise.all(users.map(u => cod(u, p, { couponCode: c.code })));
    expect(results.filter(r => r.status === 200)).toHaveLength(2);
    expect(results.filter(r => r.status === 422)).toHaveLength(2);
    expect((await db.query(`SELECT used_count FROM coupons WHERE code = $1`, [c.code])).rows[0].used_count).toBe(2);
    // The rejected checkouts must not have kept their stock.
    expect(await stockOf(p.productid)).toBe(18);
  });

  it.each([
    ['expired', { validuntil: '2020-01-01' }],
    ['not yet valid', { validfrom: '2999-01-01' }],
    ['inactive', { active: false }],
    ['below the minimum purchase', { min: 1000 }],
  ])('rejects a coupon that is %s', async (_name, opts) => {
    const u = await makeUser();
    const p = await makeProduct();
    const c = await makeCoupon(opts);
    const res = await cod(u, p, { couponCode: c.code });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('COUPON_INVALID');
  });

  it('keeps private coupons for the customers they were assigned to', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const p = await makeProduct();
    const c = await makeCoupon({ isPublic: false });
    await db.query(`INSERT INTO usercoupons (userid, couponid) VALUES ($1,$2)`, [owner.userid, c.couponid]);
    expect((await cod(other, p, { couponCode: c.code })).status).toBe(422);
    expect((await cod(owner, p, { couponCode: c.code })).status).toBe(200);
  });

  it('gives free shipping when the coupon grants it', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 40 });
    const c = await makeCoupon({ pct: 0, freeShipping: true });
    const res = await cod(u, p, { couponCode: c.code });
    expect(Number((await orderRow(res.body.orderid)).order.totalamount)).toBe(40 + 15);
  });

  it('GET-style preview via /coupon/validate matches what checkout applies', async () => {
    const u = await makeUser();
    const c = await makeCoupon({ pct: 10 });
    const ok = await api.post('/api/coupon/validate', { userid: u.userid, code: c.code.toLowerCase(), subtotal: 200 });
    expect(ok.status).toBe(200);
    expect(ok.body.discount).toBe(20);
    const bad = await api.post('/api/coupon/validate', { userid: u.userid, code: 'T_NOPE', subtotal: 200 });
    expect(bad.status).toBe(422);
  });
});

describe('quote endpoint', () => {
  it('returns the same breakdown checkout will charge, with tax and free-shipping rules', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    process.env.FREE_SHIPPING_THRESHOLD = '60';
    const u = await makeUser();
    const p = await makeProduct({ price: 100 });
    const res = await api.post('/api/checkout/quote', { userid: u.userid, ...p, method: 'cod' });
    expect(res.status).toBe(200);
    // The tax breakdown is new: it records the rate that was applied, for the invoice.
    expect(res.body.pricing).toEqual({
      storeCredit: 0, pointsDiscount: 0, subtotal: 100, discount: 0, shipping: 0, codFee: 15, tax: 10, total: 125, giftCard: 0, due: 125,
      taxBreakdown: [{ taxClass: 'standard', label: 'Tax', ratePercent: 10, amount: 10, taxable: 100 }],
    });
    const placed = await cod(u, p);
    expect(Number((await orderRow(placed.body.orderid)).order.totalamount)).toBe(125);
  });
});

describe('cart checkout', () => {
  it('creates ONE order for the whole cart, charges shipping once, and empties the cart', async () => {
    const u = await makeUser();
    const a = await makeProduct({ price: 30 });
    const b = await makeProduct({ price: 20 });
    await addToCart(u.userid, a, 2);
    await addToCart(u.userid, b, 1);

    const res = await api.post('/api/cart-payment-on-delivery/create-order', { userID: u.userid });
    expect(res.status).toBe(200);

    const orders = await db.query(`SELECT * FROM orders`);
    expect(orders.rows).toHaveLength(1);
    expect(Number(orders.rows[0].totalamount)).toBe(80 + 5 + 15); // (30*2 + 20) + shipping + COD fee
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orderitems WHERE orderid = $1`, [res.body.orderid])).rows[0].n).toBe(2);
    expect(await stockOf(a.productid)).toBe(8);
    expect(await stockOf(b.productid)).toBe(9);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });

  it('is all-or-nothing: one out-of-stock line fails the whole order and keeps the cart', async () => {
    const u = await makeUser();
    const a = await makeProduct({ stock: 10 });
    const b = await makeProduct({ stock: 1 });
    await addToCart(u.userid, a, 1);
    await addToCart(u.userid, b, 5);
    const res = await api.post('/api/cart-payment-on-delivery/create-order', { userID: u.userid });
    expect(res.status).toBe(409);
    expect(await stockOf(a.productid)).toBe(10);
    expect(await stockOf(b.productid)).toBe(1);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(2);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
  });

  it('404s on an empty cart', async () => {
    const u = await makeUser();
    const res = await api.post('/api/cart-payment-on-delivery/create-order', { userID: u.userid });
    expect(res.status).toBe(404);
  });
});

describe('order status lookup', () => {
  it('reports COD orders as confirmed and unknown orders as 404', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const { body } = await cod(u, p);
    expect((await api.get(`/api/orders/status/${body.orderid}`, u.token)).status).toBe(200);
    expect((await api.get(`/api/orders/status/99999999`, u.token)).status).toBe(404);
  });
});
