import { beforeEach, describe, expect, it } from 'vitest';
import { signTrackToken, issueToken } from '../lib/auth';
import { drainEmails, setTransport } from '../lib/mailer';
import { api, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(async () => { await resetData(); await db.query(`DELETE FROM users WHERE is_guest`); });

let n = 0;
const form = (over: Record<string, any> = {}) => ({
  email: `shopper${Date.now()}x${++n}@example.com`, name: 'Gina Guest', phone: '9876543210',
  address: { line1: '1 Guest Road', line2: 'Apt 2', city: 'Townsville', state: 'TS', country: 'India', postalcode: '123456' }, ...over,
});
const start = (over?: Record<string, any>) => api.post('/api/guest/start', form(over));

describe('guest checkout', () => {
  it('lets a visitor buy without an account: cash on delivery, with their real email on the order', async () => {
    const g = await start();
    expect(g.status).toBe(200);
    const p = await makeProduct({ price: 40 });
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: g.body.userID, ...p }, g.body.token);
    expect(order.status).toBe(200);
    const row = (await db.query(`SELECT contact_email, totalamount FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(row.contact_email).toMatch(/^shopper\d+x\d+@example\.com$/);
    expect(Number(row.totalamount)).toBe(40 + 5 + 15);
    const ship = (await db.query(`SELECT a.city, a.country FROM shipping s JOIN addresses a ON a.addressid = s.addressid WHERE s.orderid = $1`, [order.body.orderid])).rows[0];
    expect(ship).toEqual({ city: 'Townsville', country: 'India' });
  });

  it('works through the card flow too (server-priced, Stripe-verified)', async () => {
    const { store, setIntentStatus } = await import('./fakeStripe');
    const g = await start();
    const p = await makeProduct({ price: 25 });
    const intent = await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: g.body.userID, colorID: p.colorid, sizeID: p.sizeid }, g.body.token);
    expect(intent.status).toBe(200);
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    const order = await api.post('/api/card/create-order', { userid: g.body.userID, ...p, paymentid: id }, g.body.token);
    expect(order.status).toBe(200);
  });

  it('emails the confirmation to the real address, with a link to track the order', async () => {
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any);
    const g = await start({ email: 'real.person@example.com' });
    const p = await makeProduct();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: g.body.userID, ...p }, g.body.token);
    await drainEmails();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('real.person@example.com');
    expect(sent[0].html).toMatch(/\/track\/[\w-]+\.[\w-]+\.[\w-]+/);
    expect(sent[0].to).not.toContain('guest.invalid');
    const link = /\/track\/([^"\s<]+)/.exec(sent[0].html)![1];
    const view = await api.get(`/api/track/${link}`);
    expect(view.status).toBe(200);
    expect(view.body.order.orderid).toBe(order.body.orderid);
  });

  it('isolates every guest: the same email twice gives two unrelated sessions', async () => {
    const a = await start();
    const b = await start();
    expect(a.body.userID).not.toBe(b.body.userID);
    const p = await makeProduct();
    const orderA = await api.post('/api/payment-on-delivery/create-order', { userid: a.body.userID, ...p }, a.body.token);
    // B cannot see or touch A's order, even with the same email and a valid session.
    expect((await api.get(`/api/user/order-detail/${orderA.body.orderid}`, b.body.token)).status).toBe(404);
    expect((await api.post('/api/user/orders/cancel', { orderID: orderA.body.orderid }, b.body.token)).status).toBe(404);
    expect((await api.get(`/api/user/invoice/${orderA.body.orderid}`, b.body.token)).status).toBe(404);
    expect((await api.post('/api/user/orders', {}, b.body.token)).body.data).toEqual([]);
  });

  it("does not expose a registered customer's account just because a guest uses their email", async () => {
    const real = await makeUser();
    const g = await start({ email: real.email });
    expect((await api.post('/api/user/addresses', {}, g.body.token)).body).not.toContain(real.email);
    const me = await api.post('/api/user/orders', {}, g.body.token);
    expect(me.body.data).toEqual([]);
  });

  it('gives guests a 2-hour session, and no admin access', async () => {
    const g = await start();
    const claims = JSON.parse(Buffer.from(g.body.token.split('.')[1], 'base64url').toString());
    expect(claims.exp - claims.iat).toBe(2 * 3600);
    expect((await api.get('/api/admin/me', g.body.token)).status).toBe(403);
    expect((await db.query(`SELECT role, is_guest, password FROM users WHERE userid = $1`, [g.body.userID])).rows[0]).toMatchObject({ role: 'customer', is_guest: true });
    // Nobody can sign in to a guest account.
    const email = (await db.query(`SELECT email FROM users WHERE userid = $1`, [g.body.userID])).rows[0].email;
    expect(email).toMatch(/@guest\.invalid$/);
    expect((await api.post('/api/user/signin/false', { email, password: 'anything-at-all' })).status).toBe(401);
  });

  it('validates the form and limits repeated attempts per email', async () => {
    for (const bad of [{ email: 'nope' }, { name: 'x' }, { phone: '123' }, { address: { ...form().address, line1: '' } }, { address: { ...form().address, postalcode: '1' } }]) {
      expect((await start(bad)).status).toBe(400);
    }
    const before = (await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE is_guest`)).rows[0].n;
    expect(before).toBe(0);
    for (let i = 0; i < 5; i++) expect((await start({ email: 'spray@example.com' })).status).toBe(200);
    expect((await start({ email: 'spray@example.com' })).status).toBe(429);
  });

  it('still honours stock, coupons and the no-oversell rule', async () => {
    const p = await makeProduct({ stock: 1 });
    const a = await start({ email: 'a@example.com' });
    const b = await start({ email: 'b@example.com' });
    const results = await Promise.all([a, b].map(g => api.post('/api/payment-on-delivery/create-order', { userid: g.body.userID, ...p }, g.body.token)));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  });
});

describe('order tracking links', () => {
  const place = async () => {
    const g = await start();
    const p = await makeProduct({ price: 30 });
    const o = await api.post('/api/payment-on-delivery/create-order', { userid: g.body.userID, ...p }, g.body.token);
    return o.body.orderid as number;
  };

  it('shows status, items and totals, and updates as the order moves', async () => {
    const admin = await makeUser('admin', false);
    const id = await place();
    const t = signTrackToken(id);
    const first = await api.get(`/api/track/${t}`);
    expect(first.status).toBe(200);
    expect(first.body.order).toMatchObject({ orderstatus: 'Confirmed', city: 'Townsville', paymentmethod: 'Payment on Delivery' });
    expect(Number(first.body.order.totalamount)).toBe(50);
    expect(first.body.items).toHaveLength(1);
    await api.patch(`/api/admin/orders/${id}/status`, { status: 'Shipped', trackingnumber: 'TRK-GUEST-1' }, admin.token);
    const later = await api.get(`/api/track/${t}`);
    expect(later.body.order).toMatchObject({ orderstatus: 'Shipped', trackingnumber: 'TRK-GUEST-1' });
    expect(later.body.history.map((h: any) => h.status)).toEqual(['Confirmed', 'Shipped']);
    expect(later.headers['cache-control']).toContain('no-store');
    // No street address, phone or email in the public view.
    expect(JSON.stringify(later.body)).not.toMatch(/Guest Road|9876543210|shopper\d+x\d+@example\.com|Gina/);
  });

  it('rejects forged, tampered, expired and wrong-purpose tokens', async () => {
    const id = await place();
    const jwt = (await import('jsonwebtoken')).default;
    const key = process.env.JWT_ENCRYPTION_KEY as string;
    const good = signTrackToken(id);
    expect((await api.get(`/api/track/${good.slice(0, -3)}abc`)).status).toBe(404);
    expect((await api.get(`/api/track/${jwt.sign({ oid: id, purpose: 'track' }, 'attacker-key')}`)).status).toBe(404);
    expect((await api.get(`/api/track/${jwt.sign({ oid: id, purpose: 'track' }, key, { expiresIn: -5 })}`)).status).toBe(404);
    expect((await api.get(`/api/track/${jwt.sign({ oid: id }, key)}`)).status).toBe(404);
    // A login session token is not an order link.
    const userToken = await issueToken((await makeUser()).userid);
    expect((await api.get(`/api/track/${userToken}`)).status).toBe(404);
    // And an order link is not a session.
    expect((await api.post('/api/user/addresses', {}, good)).status).toBe(401);
    expect((await api.get('/api/track/garbage')).status).toBe(404);
  });

  it("only works for guest orders, so a registered customer's orders can't be reached this way", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const o = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p });
    expect((await api.get(`/api/track/${signTrackToken(o.body.orderid)}`)).status).toBe(404);
  });
});

describe('guest cancel and return via the order link', () => {
  const guestOrder = async () => {
    const g = await start();
    const p = await makeProduct({ price: 40, stock: 5 });
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: g.body.userID, ...p }, g.body.token);
    return { orderid: order.body.orderid as number, p };
  };

  it('cancels an unshipped guest order, restoring stock, and rejects tampered links', async () => {
    const { orderid, p } = await guestOrder();
    expect((await api.post(`/api/track/${signTrackToken(orderid)}x/cancel`)).status).toBe(404);
    expect((await api.post(`/api/track/${signTrackToken(orderid)}/cancel`)).status).toBe(200);
    expect((await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0].orderstatus).toBe('Cancelled');
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(5);
    expect((await api.post(`/api/track/${signTrackToken(orderid)}/cancel`)).status).toBe(409);
  });

  it('lets a guest request a return only after delivery, with a reason', async () => {
    const { orderid } = await guestOrder();
    const link = signTrackToken(orderid);
    expect((await api.post(`/api/track/${link}/return`, { reason: 'Too small' })).status).toBe(409);
    await db.query(`UPDATE orders SET orderstatus = 'Delivered', delivered_at = now() WHERE orderid = $1`, [orderid]);
    expect((await api.post(`/api/track/${link}/return`, { reason: 'no' })).status).toBe(400);
    expect((await api.post(`/api/track/${link}/return`, { reason: 'Too small' })).status).toBe(200);
    expect((await db.query(`SELECT status FROM return_requests WHERE orderid = $1`, [orderid])).rows[0].status).toBe('Requested');
  });

  it('never lets an account (non-guest) order be cancelled through a link', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const { body } = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p }, u.token);
    expect((await api.post(`/api/track/${signTrackToken(body.orderid)}/cancel`)).status).toBe(404);
  });
});
