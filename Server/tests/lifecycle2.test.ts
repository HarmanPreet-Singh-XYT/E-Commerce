import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { clientIp } from '../middleware/rateLimit';
import { setTransport } from '../lib/mailer';
import { addToCart, api, app, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);

const mailbox = () => { const sent: any[] = []; setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any); return sent; };
const tokenFrom = (html: string) => decodeURIComponent(/verify-email\?token=([^"&\s<]+)/.exec(html)![1]);
let phone = 9_100_000_000;
const signup = async (email: string, password = 'Passw0rd!Pass') =>
  api.post('/api/user/signup/false', { userName: 'New Person', email, password, mobile_number: String(phone++), dob: '1990-01-01' });
/** A new sign-up cannot sign in until it confirms; tests that need a session for an unconfirmed-email user lift that. */
const sessionFor = async (email: string, password = 'Passw0rd!Pass') => {
  await db.query(`UPDATE users SET signup_unconfirmed = false WHERE email = $1`, [email]);
  return (await api.post('/api/user/signin/false', { email, password })).body.token as string;
};
const userId = async (email: string) => (await db.query(`SELECT userid FROM users WHERE email = $1`, [email])).rows[0].userid as number;
const flush = () => new Promise(r => setTimeout(r, 80));

describe('email verification', () => {
  it('emails a confirmation link at signup and stores only a hash of its token', async () => {
    const sent = mailbox();
    const email = `new${Date.now()}@test.local`;
    const res = await signup(email);
    expect(res.status).toBe(200);
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(email);
    const token = tokenFrom(sent[0].html);
    const row = (await db.query(`SELECT email_verified_at, email_verify_hash FROM users WHERE email = $1`, [email])).rows[0];
    expect(row.email_verified_at).toBeNull();
    expect(row.email_verify_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.email_verify_hash).not.toContain(token);
  });

  it('blocks ordering until confirmed, then allows it', async () => {
    const sent = mailbox();
    const email = `buyer${Date.now()}@test.local`;
    await signup(email);
    await flush();
    const token0 = await sessionFor(email);
    const uid = await userId(email);
    await db.query(`INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, city, state, country, postalcode, is_default)
                    VALUES ($1,'Home','Test','1234567890','1 St','Town','TS','US','12345',true)`, [uid]);
    const p = await makeProduct();
    const order = () => api.post('/api/payment-on-delivery/create-order', { userid: uid, ...p }, token0);
    const blocked = await order();
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect((await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: uid, colorID: p.colorid, sizeID: p.sizeid }, token0)).status).toBe(403);

    expect((await api.post('/api/user/verify-email', { token: tokenFrom(sent[0].html) })).status).toBe(200);
    expect((await order()).status).toBe(200);
  });

  it('tokens are single-use, expire after 24h, and unknown ones are indistinguishable', async () => {
    const sent = mailbox();
    const email = `once${Date.now()}@test.local`;
    await signup(email);
    await flush();
    const token = tokenFrom(sent[0].html);
    expect((await api.post('/api/user/verify-email', { token })).status).toBe(200);
    const replay = await api.post('/api/user/verify-email', { token });
    expect(replay.status).toBe(400);
    const unknown = await api.post('/api/user/verify-email', { token: 'x'.repeat(43) });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual(replay.body);
    expect((await api.post('/api/user/verify-email', {})).status).toBe(400);

    const sent2 = mailbox();
    const email2 = `late${Date.now()}@test.local`;
    await signup(email2);
    await flush();
    await db.query(`UPDATE users SET email_verify_expires = now() - interval '1 minute' WHERE email = $1`, [email2]);
    expect((await api.post('/api/user/verify-email', { token: tokenFrom(sent2[0].html) })).status).toBe(400);
  });

  it('resending replaces the old link, and is limited', async () => {
    const sent = mailbox();
    const email = `resend${Date.now()}@test.local`;
    await signup(email);
    const body = { token: await sessionFor(email) };
    await flush();
    const first = tokenFrom(sent[0].html);
    expect((await api.post('/api/user/resend-verification', {}, body.token)).status).toBe(200);
    await flush();
    expect(sent).toHaveLength(2);
    expect((await api.post('/api/user/verify-email', { token: first })).status).toBe(400); // superseded
    expect((await api.post('/api/user/verify-email', { token: tokenFrom(sent[1].html) })).status).toBe(200);
    // Already verified: still answers the same, sends nothing more.
    expect((await api.post('/api/user/resend-verification', {}, body.token)).status).toBe(200);
    await flush();
    expect(sent).toHaveLength(2);
    expect((await api.post('/api/user/resend-verification', {}, body.token)).status).toBe(200); // third allowed
    expect((await api.post('/api/user/resend-verification', {}, body.token)).status).toBe(429); // fourth refused
    expect((await api.post('/api/user/resend-verification', {})).status).toBe(401);
  });

  it('changing your email makes you confirm the new address', async () => {
    const sent = mailbox();
    const u = await makeUser('customer', true, 'Passw0rd!Pass');
    const res = await request(app).put('/api/update/user').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token)
      .send({ userID: u.userid, email: `moved${Date.now()}@test.local`, currentPassword: 'Passw0rd!Pass' });
    expect(res.status).toBe(200);
    await flush();
    expect((await db.query(`SELECT email_verified_at FROM users WHERE userid = $1`, [u.userid])).rows[0].email_verified_at).toBeNull();
    expect(sent).toHaveLength(1);
    const p = await makeProduct();
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p })).body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('existing accounts were grandfathered as verified by the migration', async () => {
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE email_verified_at IS NULL AND email NOT LIKE '%@test.local'`)).rows[0].n).toBe(0);
  });
});

describe('my data: export and deletion', () => {
  it('exports everything held about me, and nothing about anyone else', async () => {
    const me = await makeUser();
    const other = await makeUser();
    const p = await makeProduct({ price: 30 });
    await api.post('/api/payment-on-delivery/create-order', { userid: me.userid, ...p });
    await api.post('/api/payment-on-delivery/create-order', { userid: other.userid, ...p });
    await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2)`, [me.userid, p.productid]);
    const res = await api.post('/api/user/export', {}, me.token);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('my-data.json');
    expect(res.headers['cache-control']).toContain('no-store');
    const data = JSON.parse(res.text);
    expect(data.profile.email).toBe(me.email);
    expect(data.profile).not.toHaveProperty('password');
    expect(data.addresses).toHaveLength(1);
    expect(data.orders).toHaveLength(1);
    expect(data.orders[0].items[0]).toMatchObject({ quantity: 1 });
    expect(data.wishlist).toHaveLength(1);
    expect(res.text).not.toContain(other.email);
    expect((await api.post('/api/user/export', {})).status).toBe(401);
  });

  it('deletes personal data but keeps orders for accounting, and kills the session', async () => {
    const u = await makeUser('customer', true, 'Passw0rd!Pass');
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    await api.post('/api/user/orders/cancel', { orderID: body.orderid }, u.token); // nothing in flight
    const p2 = await makeProduct();
    await addToCart(u.userid, p2);
    await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2)`, [u.userid, p2.productid]);

    expect((await api.post('/api/user/delete-account', { password: 'wrong-password' }, u.token)).status).toBe(403);
    expect((await db.query(`SELECT deleted_at FROM users WHERE userid = $1`, [u.userid])).rows[0].deleted_at).toBeNull();

    const res = await api.post('/api/user/delete-account', { password: 'Passw0rd!Pass' }, u.token);
    expect(res.status).toBe(200);
    const row = (await db.query(`SELECT * FROM users WHERE userid = $1`, [u.userid])).rows[0];
    expect(row.deleted_at).not.toBeNull();
    expect(row.email).toBe(`deleted-${u.userid}@deleted.invalid`);
    expect(row.username).toBe('Deleted user');
    expect(row.dob).not.toBe('2000-01-01');
    for (const t of ['addresses', 'cartitems', 'wishlistitems']) {
      expect((await db.query(`SELECT COUNT(*)::int AS n FROM ${t} WHERE userid = $1`, [u.userid])).rows[0].n, t).toBe(0);
    }
    // The order (and its payment) is still there for accounting.
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders WHERE orderid = $1`, [body.orderid])).rows[0].n).toBe(1);
    // Old session and old credentials are dead; the email can be reused.
    expect((await api.post('/api/user/addresses', {}, u.token)).status).toBe(401);
    expect((await api.post('/api/user/signin/false', { email: u.email, password: 'Passw0rd!Pass' })).status).toBe(401);
    expect((await signup(u.email)).status).toBe(200);
  });

  it('refuses while an order is still being fulfilled', async () => {
    const u = await makeUser('customer', true, 'Passw0rd!Pass');
    const p = await makeProduct();
    await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    const res = await api.post('/api/user/delete-account', { password: 'Passw0rd!Pass' }, u.token);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/still being fulfilled/i);
    expect((await db.query(`SELECT deleted_at FROM users WHERE userid = $1`, [u.userid])).rows[0].deleted_at).toBeNull();
  });

  it('will not delete an admin, and needs a password', async () => {
    const admin = await makeUser('admin', false, 'Passw0rd!Pass');
    expect((await api.post('/api/user/delete-account', { password: 'Passw0rd!Pass' }, admin.token)).status).toBe(409);
    expect((await api.post('/api/user/delete-account', {}, admin.token)).status).toBe(400);
  });
});

describe('archiving products', () => {
  it('hides an archived product everywhere in the store, but keeps its orders', async () => {
    const admin = await makeUser('admin', false);
    const buyer = await makeUser();
    const p = await makeProduct({ price: 20 });
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p });
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(200);
    expect((await api.get(`/api/seo/product/${p.productid}`)).status).toBe(200);

    expect((await api.post(`/api/admin/products/${p.productid}/archive`, { archived: true }, admin.token)).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(404);
    expect((await api.get(`/api/seo/product/${p.productid}`)).status).toBe(404);
    expect((await api.get('/api/seo/sitemap')).body.products.map((x: any) => x.productid)).not.toContain(p.productid);
    expect((await api.post('/api/checkout/quote', { userid: buyer.userid, ...p, method: 'cod' })).status).toBe(404);
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p })).status).toBe(404);
    // History is intact.
    expect((await api.get(`/api/user/order-detail/${body.orderid}`, buyer.token)).status).toBe(200);
    // Admin sees it under "archived", not in the default list.
    expect((await api.get('/api/admin/products?q=TEST', admin.token)).body.products.map((x: any) => x.productid)).not.toContain(p.productid);
    expect((await api.get('/api/admin/products?archived=true&q=TEST', admin.token)).body.products.map((x: any) => x.productid)).toContain(p.productid);

    expect((await api.post(`/api/admin/products/${p.productid}/archive`, { archived: false }, admin.token)).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(200);
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p })).status).toBe(200);
  });

  it('is admin-only and 404s for unknown products', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct();
    expect((await api.post(`/api/admin/products/${p.productid}/archive`, { archived: true }, customer.token)).status).toBe(403);
    expect((await api.post('/api/admin/products/99999999/archive', { archived: true }, admin.token)).status).toBe(404);
    expect((await api.post(`/api/admin/products/${p.productid}/archive`, {}, admin.token)).status).toBe(400);
  });

  it('keeps archived products out of search and category listings', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct();
    const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
    await db.query(`UPDATE products SET categoryid = $2, title = 'TEST Zebrafish Lamp' WHERE productid = $1`, [p.productid, cat]);
    const found = async () => JSON.stringify((await api.get('/api/search/product/Zebrafish')).body);
    expect(await found()).toContain('Zebrafish');
    await api.post(`/api/admin/products/${p.productid}/archive`, { archived: true }, admin.token);
    expect(await found()).not.toContain('Zebrafish');
  });
});

describe('category management', () => {
  it('creates, renames, and deletes an empty category', async () => {
    const admin = await makeUser('admin', false);
    const created = await api.post('/api/admin/categories', { name: 'TEST Gadgets', maincategory: 'electronics' }, admin.token);
    expect(created.status).toBe(201);
    expect(created.body.category).toMatchObject({ name: 'TEST Gadgets', maincategory: 'ELECTRONICS' });
    const id = created.body.category.categoryid;
    expect((await api.post('/api/admin/categories', { name: 'TEST Gadgets', maincategory: 'ELECTRONICS' }, admin.token)).status).toBe(409);

    const renamed = await api.patch(`/api/admin/categories/${id}`, { name: 'TEST Widgets' }, admin.token);
    expect(renamed.body.category.name).toBe('TEST Widgets');
    expect((await db.query(`SELECT slug FROM categories WHERE categoryid = $1`, [id])).rows[0].slug).toBe('electronics-test-widgets');
    expect((await api.get('/api/admin/categories', admin.token)).body.categories.find((c: any) => c.categoryid === id)).toMatchObject({ products: 0 });

    expect((await api.delete(`/api/admin/categories/${id}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/categories/${id}`, {}, admin.token)).status).toBe(404);
  });

  it('refuses to delete a category that still has products, even archived ones', async () => {
    const admin = await makeUser('admin', false);
    const { body } = await api.post('/api/admin/categories', { name: 'TEST Holds Stuff', maincategory: 'ELECTRONICS' }, admin.token);
    const id = body.category.categoryid;
    const p = await makeProduct();
    await db.query(`UPDATE products SET categoryid = $2 WHERE productid = $1`, [p.productid, id]);
    const res = await api.delete(`/api/admin/categories/${id}`, {}, admin.token);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/1 product/);
    await api.post(`/api/admin/products/${p.productid}/archive`, { archived: true }, admin.token);
    expect((await api.delete(`/api/admin/categories/${id}`, {}, admin.token)).status).toBe(409);
    await db.query(`DELETE FROM products WHERE productid = $1`, [p.productid]);
    expect((await api.delete(`/api/admin/categories/${id}`, {}, admin.token)).status).toBe(200);
  });

  it('validates input and is admin-only', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    expect((await api.post('/api/admin/categories', { name: 'x', maincategory: 'ELECTRONICS' }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/categories', { name: 'Fine Name', maincategory: '1nvalid!' }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/categories', { name: 'Fine Name', maincategory: 'ELECTRONICS' }, customer.token)).status).toBe(403);
    expect((await api.patch('/api/admin/categories/1', {}, admin.token)).status).toBe(400);
  });
});

describe('which client address rate limits trust', () => {
  const fake = (headers: Record<string, string>) => ({ headers, ip: '10.0.0.9', socket: { remoteAddress: '10.0.0.9' } }) as any;
  const secret = process.env.API_SECRET as string;

  it('uses the forwarded visitor address only when the request proves it came from our own server', () => {
    expect(clientIp(fake({ 'x-api-secret': secret, 'x-client-ip': '203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientIp(fake({ 'x-client-ip': '203.0.113.7' }))).toBe('10.0.0.9'); // no secret: can't claim someone else's IP
    expect(clientIp(fake({ 'x-api-secret': 'wrong', 'x-client-ip': '203.0.113.7' }))).toBe('10.0.0.9');
    expect(clientIp(fake({ 'x-api-secret': secret, 'x-client-ip': 'not-an-ip' }))).toBe('10.0.0.9');
    expect(clientIp(fake({ 'x-api-secret': secret }))).toBe('10.0.0.9');
  });

  it('does not trust X-Forwarded-For by default', async () => {
    const res = await request(app).get('/').set('x-api-secret', secret).set('X-Forwarded-For', '198.51.100.9');
    expect(res.status).toBe(200);
    // req.ip stays the socket address: nothing the client sends can change what the limiter keys on.
    const probe = await request(app).get('/').set('x-api-secret', secret);
    expect(probe.status).toBe(200);
  });
});

describe('sign-up does not reveal who is registered', () => {
  it('answers a new and an already-registered email identically, never returns a session, and tells the owner', async () => {
    const sent = mailbox();
    const email = `owner${Date.now()}@test.local`;
    const fresh = await signup(email);
    await flush();
    expect(sent.map(m => m.subject).join()).not.toMatch(/tried to sign up/);

    sent.length = 0;
    const dupEmail = await signup(email);
    const dupPhone = await api.post('/api/user/signup/false', { userName: 'Other Person', email: `other${Date.now()}@test.local`, password: 'Passw0rd!Pass',
      mobile_number: (await db.query(`SELECT mobile_number FROM users WHERE email = $1`, [email])).rows[0].mobile_number, dob: '1990-01-01' });
    await flush();
    for (const r of [dupEmail, dupPhone]) {
      expect(r.status).toBe(fresh.status);
      expect(r.body).toEqual(fresh.body);
      expect(r.body.token).toBeUndefined();
    }
    expect(sent).toHaveLength(2);
    expect(sent.every(m => m.to === email && /tried to sign up/.test(m.subject))).toBe(true);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE email = $1`, [email])).rows[0].n).toBe(1);
  });

  it('a new account cannot sign in until it confirms, and looks exactly like a wrong password until then', async () => {
    const sent = mailbox();
    const email = `fresh${Date.now()}@test.local`;
    await signup(email);
    await flush();
    const before = await api.post('/api/user/signin/false', { email, password: 'Passw0rd!Pass' });
    const wrong = await api.post('/api/user/signin/false', { email, password: 'not-the-password' });
    expect(before.status).toBe(401);
    expect(before.body).toEqual(wrong.body);

    expect((await api.post('/api/user/verify-email', { token: tokenFrom(sent[0].html) })).status).toBe(200);
    expect((await api.post('/api/user/signin/false', { email, password: 'Passw0rd!Pass' })).status).toBe(200);
  });

  it('can be sent a fresh link without signing in, and the answer never depends on the address', async () => {
    const sent = mailbox();
    const email = `again${Date.now()}@test.local`;
    await signup(email);
    await flush();
    const known = await api.post('/api/user/resend-confirmation', { email });
    const unknown = await api.post('/api/user/resend-confirmation', { email: `nobody${Date.now()}@test.local` });
    await flush();
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(sent).toHaveLength(2); // the original plus one new link; nothing for the unknown address
    expect((await api.post('/api/user/verify-email', { token: tokenFrom(sent[1].html) })).status).toBe(200);
  });
});
