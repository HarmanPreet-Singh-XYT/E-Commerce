import bcrypt from 'bcrypt';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { issueToken } from '../lib/auth';
import { setIntentStatus, store } from './fakeStripe';
import { addToCart, api, app, db, makeCoupon, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);

const PASSWORD = 'Passw0rd!Pass';

describe('identity: a request can only ever act as the session owner', () => {
  // Every endpoint that acts on one customer's data, with a body naming `victim`.
  const victimRoutes = (victim: number, p: { productid: number; colorid: number; sizeid: number }): [string, string, object][] => [
    ['post', '/api/payment-on-delivery/create-order', { userid: victim, ...p }],
    ['post', '/api/card/create-order', { userid: victim, ...p, paymentid: 'pi_x' }],
    ['post', '/api/create/payment/create-payment-intent', { item: p.productid, userID: victim, colorID: p.colorid, sizeID: p.sizeid }],
    ['post', '/api/cart-payment-on-delivery/create-order', { userID: victim }],
    ['post', '/api/cart-card/create-order', { userID: victim, paymentid: 'pi_x' }],
    ['post', '/api/create/cart-payment/create-payment-intent', { userID: victim }],
    ['post', '/api/checkout/quote', { userid: victim, ...p, method: 'cod' }],
    ['post', '/api/coupon/validate', { userid: victim, code: 'T_ANY', subtotal: 10 }],
    ['post', '/api/user/addresses', { userID: victim }],
    ['post', '/api/user/cart-items', { userID: victim }],
    ['post', '/api/user/wishlist-items', { userID: victim }],
    ['post', '/api/user/coupons', { userID: victim }],
    ['post', '/api/user/insert/cartitem', { userID: victim, productID: p.productid, quantity: 1, sizeID: p.sizeid, colorID: p.colorid }],
    ['post', '/api/user/insert/wishlistitem', { userID: victim, productID: p.productid, wishlistItemID: 1 }],
    ['delete', '/api/user/delete/cartitem', { userID: victim, cartItemID: 1 }],
    ['post', '/api/review/create', { userID: victim, productID: p.productid, rating: 5, title: 'great', comment: 'nice nice' }],
    ['put', '/api/update/user', { userID: victim, userName: 'Hijacked' }],
    ['post', '/api/update/user/set-default-address', { userID: victim, addressID: 1 }],
    ['delete', '/api/update/user/delete/address', { userID: victim, addressID: 1 }],
  ];
  const send = (method: string, url: string, body: object, token?: string) => {
    const r = (request(app) as any)[method](url).set('x-api-secret', process.env.API_SECRET as string).send(body);
    return token ? r.set('x-user-token', token) : r;
  };

  it('rejects every user-scoped route with no session (401)', async () => {
    const victim = await makeUser();
    const p = await makeProduct();
    for (const [m, url, body] of victimRoutes(victim.userid, p)) {
      const res = await send(m, url, body);
      expect(res.status, `${m} ${url}`).toBe(401);
    }
  });

  it('rejects garbage and wrongly-signed tokens (401)', async () => {
    const victim = await makeUser();
    const p = await makeProduct();
    const wrongKey = (await import('jsonwebtoken')).default.sign({ userID: victim.userid, tv: 0 }, 'attacker-key');
    for (const token of ['garbage', wrongKey]) {
      for (const [m, url, body] of victimRoutes(victim.userid, p)) {
        expect((await send(m, url, body, token)).status, `${m} ${url}`).toBe(401);
      }
    }
  });

  it("rejects an attacker's valid session naming someone else's userID (403) and changes nothing", async () => {
    const victim = await makeUser();
    const attacker = await makeUser();
    const p = await makeProduct();
    await addToCart(victim.userid, p, 2);
    for (const [m, url, body] of victimRoutes(victim.userid, p)) {
      const res = await send(m, url, body, attacker.token);
      expect(res.status, `${m} ${url}`).toBe(403);
    }
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
    expect((await db.query(`SELECT quantity FROM cartitems WHERE userid = $1`, [victim.userid])).rows).toEqual([{ quantity: 2 }]);
    expect((await db.query(`SELECT username FROM users WHERE userid = $1`, [victim.userid])).rows[0].username).not.toBe('Hijacked');
  });

  it("blocks the URL-param variant: another user's cart cannot be read via /checkout-cart/product-details/:userID", async () => {
    const victim = await makeUser();
    const attacker = await makeUser();
    const p = await makeProduct();
    await addToCart(victim.userid, p, 1);
    expect((await api.get(`/api/checkout-cart/product-details/${victim.userid}`, attacker.token)).status).toBe(403);
    expect((await api.get(`/api/checkout-cart/product-details/${victim.userid}`, victim.token)).status).toBe(200);
    expect((await api.get(`/api/checkout-cart/product-details/${victim.userid}`)).status).toBe(401);
  });

  it('fills in the userID from the session when the client omits it', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await request(app).post('/api/payment-on-delivery/create-order')
      .set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token)
      .send({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid });
    expect(res.status).toBe(200);
    expect((await db.query(`SELECT userid FROM orders WHERE orderid = $1`, [res.body.orderid])).rows[0].userid).toBe(u.userid);
  });

  it("hides other customers' orders: status, detail, timeline, cancel, invoice and return all look like 'not found'", async () => {
    const owner = await makeUser();
    const attacker = await makeUser();
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: owner.userid, ...p });
    const id = body.orderid;
    expect((await api.get(`/api/orders/status/${id}`, attacker.token)).status).toBe(404);
    expect((await api.get(`/api/user/order-detail/${id}`, attacker.token)).status).toBe(404);
    expect((await api.post('/api/user/orders/timeline', { orderID: id }, attacker.token)).status).toBe(404);
    expect((await api.post('/api/user/orders/cancel', { orderID: id }, attacker.token)).status).toBe(404);
    expect((await api.get(`/api/user/invoice/${id}`, attacker.token)).status).toBe(404);
    expect((await api.post('/api/user/returns', { orderID: id, reason: 'not mine at all' }, attacker.token)).status).toBe(404);
    // ...but the owner sees them all.
    expect((await api.get(`/api/orders/status/${id}`, owner.token)).status).toBe(200);
    expect((await api.get(`/api/user/order-detail/${id}`, owner.token)).status).toBe(200);
  });

  it('is not fooled by role claims or an Authorization header for a different user', async () => {
    const victim = await makeUser();
    const attacker = await makeUser();
    const res = await request(app).post('/api/user/addresses')
      .set('x-api-secret', process.env.API_SECRET as string).set('Authorization', `Bearer ${attacker.token}`).send({ userID: victim.userid });
    expect(res.status).toBe(403);
  });
});

describe('sessions are revocable', () => {
  it('a password reset signs out every existing session', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    expect((await api.post('/api/user/addresses', {}, u.token)).status).toBeLessThan(500);
    expect((await api.post('/api/user/addresses', {}, u.token)).status).not.toBe(401);
    await db.query(`UPDATE users SET otp = $2 WHERE userid = $1`, [u.userid, `123456:${Date.now() + 60_000}`]);
    const reset = await api.post('/api/user/reset-password', { email: u.email, otp: '123456', password: 'BrandNewPass1!' });
    expect(reset.status).toBe(200);
    expect((await api.post('/api/user/addresses', {}, u.token)).status).toBe(401);
    // The new password works and yields a working session.
    const login = await api.post('/api/user/signin/false', { email: u.email, password: 'BrandNewPass1!' });
    expect(login.status).toBe(200);
    expect((await api.post('/api/user/addresses', {}, login.body.token)).status).not.toBe(401);
  });

  it('changing your password signs out other sessions but hands this one a fresh token', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    const other = await issueToken(u.userid);
    const res = await api.post('/api/update/user', {}, u.token).then(() =>
      request(app).put('/api/update/user').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token)
        .send({ userID: u.userid, password: 'AnotherPass1!x', currentPassword: PASSWORD }));
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect((await api.post('/api/user/addresses', {}, other)).status).toBe(401);
    expect((await api.post('/api/user/addresses', {}, u.token)).status).toBe(401);
    expect((await api.post('/api/user/addresses', {}, res.body.token)).status).not.toBe(401);
  });

  it('deleting the account invalidates its token', async () => {
    const u = await makeUser();
    await db.query(`DELETE FROM users WHERE userid = $1`, [u.userid]);
    expect((await api.post('/api/user/addresses', {}, u.token)).status).toBe(401);
  });
});

describe('credential changes need the current password', () => {
  const put = (u: { token: string }, body: object) =>
    request(app).put('/api/update/user').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token).send(body);

  it('refuses an email or password change without (or with the wrong) current password', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    for (const change of [{ email: 'new@example.com' }, { password: 'Whatever123!x' }]) {
      expect((await put(u, { userID: u.userid, ...change })).status).toBe(403);
      expect((await put(u, { userID: u.userid, ...change, currentPassword: 'wrong-password' })).status).toBe(403);
    }
    const row = (await db.query(`SELECT email FROM users WHERE userid = $1`, [u.userid])).rows[0];
    expect(row.email).toBe(u.email);
  });

  it('allows them with the right password, and still blocks taking someone else\'s email', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    const other = await makeUser();
    const taken = await put(u, { userID: u.userid, email: other.email, currentPassword: PASSWORD });
    expect(taken.status).toBe(409);
    const ok = await put(u, { userID: u.userid, email: `changed${Date.now()}@test.local`, currentPassword: PASSWORD });
    expect(ok.status).toBe(200);
    expect((await db.query(`SELECT email FROM users WHERE userid = $1`, [u.userid])).rows[0].email).toMatch(/^changed\d+@test\.local$/);
  });

  it('does not ask for it when changing harmless details', async () => {
    const u = await makeUser();
    expect((await put(u, { userID: u.userid, userName: 'Renamed Person' })).status).toBe(200);
  });
});

describe('sign-in and password reset do not leak or allow guessing', () => {
  it('answers identically for an unknown email and a wrong password', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    const wrong = await api.post('/api/user/signin/false', { email: u.email, password: 'definitely-wrong' });
    const unknown = await api.post('/api/user/signin/false', { email: 'nobody-here@example.com', password: 'definitely-wrong' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('locks an account out of guessing after 10 attempts (even with a correct password afterwards)', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    for (let i = 0; i < 10; i++) await api.post('/api/user/signin/false', { email: u.email, password: `guess-${i}-xxxx` });
    const res = await api.post('/api/user/signin/false', { email: u.email, password: PASSWORD });
    expect(res.status).toBe(429);
  });

  it('does not reveal whether an email has an account when requesting a reset code', async () => {
    const res = await api.post('/api/user/send-forgot-otp', { email: 'ghost-account@example.com' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: 'OTP sent successfully' });
  });

  it('burns the OTP after 5 wrong guesses, so brute force cannot win', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    await db.query(`UPDATE users SET otp = $2 WHERE userid = $1`, [u.userid, `424242:${Date.now() + 60_000}`]);
    for (const guess of ['000001', '000002', '000003', '000004', '000005']) {
      expect((await api.post('/api/user/reset-password', { email: u.email, otp: guess, password: 'BrandNewPass1!' })).status).toBe(400);
    }
    // Even the right code is now refused.
    expect((await api.post('/api/user/reset-password', { email: u.email, otp: '424242', password: 'BrandNewPass1!' })).status).toBe(400);
    expect((await db.query(`SELECT otp FROM users WHERE userid = $1`, [u.userid])).rows[0].otp).toBeNull();
  });

  it('makes an OTP single-use', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    await db.query(`UPDATE users SET otp = $2 WHERE userid = $1`, [u.userid, `111222:${Date.now() + 60_000}`]);
    expect((await api.post('/api/user/reset-password', { email: u.email, otp: '111222', password: 'FirstReset123!' })).status).toBe(200);
    expect((await api.post('/api/user/reset-password', { email: u.email, otp: '111222', password: 'SecondReset123!' })).status).toBe(400);
    const hash = (await db.query(`SELECT password FROM users WHERE userid = $1`, [u.userid])).rows[0].password;
    expect(await bcrypt.compare('FirstReset123!', hash)).toBe(true);
  });

  it('still rejects an expired OTP', async () => {
    const u = await makeUser('customer', true, PASSWORD);
    await db.query(`UPDATE users SET otp = $2 WHERE userid = $1`, [u.userid, `555555:${Date.now() - 1000}`]);
    expect((await api.post('/api/user/reset-password', { email: u.email, otp: '555555', password: 'BrandNewPass1!' })).status).toBe(410);
  });
});

describe('shared secret', () => {
  it('rejects a wrong secret of the same length, a different length, and none', async () => {
    const real = process.env.API_SECRET as string;
    for (const secret of ['x'.repeat(real.length), 'short', undefined]) {
      const r = request(app).get('/');
      if (secret) r.set('x-api-secret', secret);
      expect((await r).status).toBe(401);
    }
    expect((await request(app).get('/').set('x-api-secret', real)).status).toBe(200);
  });
});

describe('abuse controls', () => {
  it('rate-limits coupon guessing per customer', async () => {
    const u = await makeUser();
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await api.post('/api/coupon/validate', { userid: u.userid, code: `T_GUESS${i}`, subtotal: 50 })).status);
    expect(statuses.slice(0, 20).every(s => s === 422)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
    // Another customer is unaffected.
    const v = await makeUser();
    expect((await api.post('/api/coupon/validate', { userid: v.userid, code: 'T_NOPE', subtotal: 50 })).status).toBe(422);
  });

  it('caps a line item at 99 units', async () => {
    const u = await makeUser();
    const p = await makeProduct({ stock: 1000 });
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p, quantity: 20 })).status).toBe(200);
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,100,$3,$4)`, [u.userid, p.productid, p.sizeid, p.colorid]);
    expect((await api.post('/api/cart-payment-on-delivery/create-order', { userID: u.userid })).status).toBe(404);
  });

  it('limits repeated contact-form messages from one address', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await api.post('/api/contact', { name: 'Spammer', email: 'spam@example.com', phone: '9876543210', method: 'email', message: 'buy now buy now' })).status);
    }
    expect(statuses[5]).toBe(429);
  });
});

describe('catalogue writes are admin-only', () => {
  const create = { title: 'TEST Sneaky', description: 'd', price: 1, discount: 1, stock: 1, tags: 't', imgLink: 'https://example.com/i.png', imgAlt: 'alt', isSale: false, isNew: true, isDiscount: false, categoryID: 1 };

  it.each(['/api/product/create', '/api/product/create/image', '/api/product/create/size', '/api/product/create/color'])('%s rejects anonymous users and customers', async url => {
    const customer = await makeUser();
    expect((await api.post(url, create)).status).toBe(401);
    expect((await api.post(url, create, customer.token)).status).toBe(403);
  });
  it('writes nothing when a customer tries', async () => {
    const customer = await makeUser();
    await api.post('/api/product/create', create, customer.token);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE title = 'TEST Sneaky'`)).rows[0].n).toBe(0);
  });
});

describe('admin audit trail', () => {
  it('records who changed what, including failures, but not reads', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ stock: 5 });
    await api.get('/api/admin/stats', admin.token);
    await api.post(`/api/admin/products/${p.productid}/stock`, { delta: 3 }, admin.token);
    await api.post(`/api/admin/products/${p.productid}/stock`, { delta: -999 }, admin.token);
    await new Promise(r => setTimeout(r, 100));
    const log = (await db.query(`SELECT admin_id, method, path, status, body FROM admin_audit_log ORDER BY auditid`)).rows;
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ admin_id: admin.userid, method: 'POST', path: `/api/admin/products/${p.productid}/stock`, status: 200, body: { delta: 3 } });
    expect(log[1].status).toBe(409);
  });
});

describe('price integrity between paying and ordering', () => {
  it('refunds instead of booking an order at a price the customer did not pay', async () => {
    const u = await makeUser();
    const p = await makeProduct({ price: 50 });
    await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid });
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    await db.query(`UPDATE products SET discount = 80 WHERE productid = $1`, [p.productid]); // admin edits the price mid-checkout

    const res = await api.post('/api/card/create-order', { userid: u.userid, ...p, paymentid: id });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/refunded/i);
    expect(store.refunds).toEqual([{ payment_intent: id }]);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
  });
});

describe('reviews', () => {
  const review = (u: { userid: number }, productid: number) =>
    api.post('/api/review/create', { userID: u.userid, productID: productid, rating: 5, title: 'Great', comment: 'Really good stuff' });

  it('only lets customers with a real order review, once', async () => {
    const buyer = await makeUser();
    const stranger = await makeUser();
    const p = await makeProduct();
    expect((await review(stranger, p.productid)).status).toBe(403);
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p });
    // Not delivered yet: the customer hasn't had the product, so they can't review it.
    expect((await review(buyer, p.productid)).status).toBe(403);
    await db.query(`UPDATE orders SET orderstatus = 'Delivered' WHERE orderid = $1`, [body.orderid]);
    expect((await review(buyer, p.productid)).status).toBe(200);
    expect((await review(buyer, p.productid)).status).toBe(409);
  });

  it('editing a review updates the average, and the review count is the real total', async () => {
    const p = await makeProduct({ stock: 50 });
    const stars = async () => Number((await db.query(`SELECT stars FROM productparams WHERE productid = $1`, [p.productid])).rows[0].stars);
    const users = [];
    for (let i = 0; i < 12; i++) {
      const u = await makeUser();
      const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
      await db.query(`UPDATE orders SET orderstatus = 'Delivered' WHERE orderid = $1`, [body.orderid]);
      await api.post('/api/review/create', { userID: u.userid, productID: p.productid, rating: 5, title: 'Great', comment: 'Really good stuff' }, u.token);
      users.push(u);
    }
    expect(await stars()).toBe(5);
    const shown = (await api.get(`/api/product/${p.productid}`)).body.data;
    expect(shown.reviews).toHaveLength(10);
    expect(shown.reviewcount).toBe(12);

    const mine = (await db.query(`SELECT reviewid FROM reviews WHERE userid = $1`, [users[0].userid])).rows[0].reviewid;
    const edit = await api.patch('/api/review/edit', { reviewID: mine, userID: users[0].userid, productID: p.productid, rating: 1, title: 'Meh', comment: 'Changed my mind' }, users[0].token);
    expect(edit.status).toBe(200);
    expect(await stars()).toBeCloseTo((11 * 5 + 1) / 12, 5);
  });

  it('does not accept reviews backed only by a cancelled order', async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p });
    await api.post('/api/user/orders/cancel', { orderID: body.orderid }, buyer.token);
    expect((await review(buyer, p.productid)).status).toBe(403);
  });
});

let phoneSeq = Date.now() % 9_000_000;
describe('passwords with symbols', () => {
  const signup = (email: string, password: string) =>
    api.post('/api/user/signup/false', { userName: 'Sym Bol', email, password, mobile_number: `+1555${String(phoneSeq++).padStart(7, '0')}`, dob: '1990-01-01' });

  it('are stored as typed, and accounts created with the old HTML-escaped hash still sign in', async () => {
    const pw = `a&b<c>"d'/e!`;
    const email = `sym${Date.now()}@example.com`;
    expect((await signup(email, pw)).status).toBe(200);
    await db.query(`UPDATE users SET signup_unconfirmed = false WHERE email = $1`, [email]);
    expect((await api.post('/api/user/signin/false', { email: email, password: pw })).status).toBe(200);
    // the hash is of the raw password, not an escaped copy
    const row = (await db.query(`SELECT password FROM users WHERE email = $1`, [email])).rows[0];
    expect(await bcrypt.compare(pw, row.password)).toBe(true);

    // legacy account: hash of the escaped form
    const legacy = 'a&amp;b&lt;c&gt;&quot;d&#x27;&#x2F;e!';
    await db.query(`UPDATE users SET password = $1 WHERE email = $2`, [bcrypt.hashSync(legacy, 4), email]);
    expect((await api.post('/api/user/signin/false', { email: email, password: pw })).status).toBe(200);
    expect((await api.post('/api/user/signin/false', { email: email, password: 'wrong-pass-1' })).status).toBe(401);
  });

  it('keeps apostrophes in email addresses so the account can be found again', async () => {
    const email = `o'brien${Date.now()}@example.com`;
    expect((await signup(email, 'longenough1')).status).toBe(200);
    expect((await db.query(`SELECT 1 FROM users WHERE email = $1`, [email])).rowCount).toBe(1);
    await db.query(`UPDATE users SET signup_unconfirmed = false WHERE email = $1`, [email]);
    expect((await api.post('/api/user/signin/false', { email, password: 'longenough1' })).status).toBe(200);
  });

  it('the removed native Google endpoint no longer mints sessions', async () => {
    const u = await makeUser();
    const res = await api.post('/api/native/auth/google', { email: u.email });
    expect(res.status).toBe(404);
    expect(res.body.token).toBeUndefined();
  });

  it('reports which sign-up field is wrong', async () => {
    const res = await signup('not-an-email', 'longenough1');
    expect(res.status).toBe(400);
    expect(res.body.fields).toContain('email');
  });
});
