import type { BrowserContext } from '@playwright/test';
import { Pool } from 'pg';

export const API_URL = process.env.E2E_API_URL ?? 'http://localhost:3500';
export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const API_SECRET = process.env.E2E_API_SECRET ?? 'e2e-secret';

export const db = new Pool({
  host: process.env.E2E_DB_HOST ?? 'localhost',
  port: Number(process.env.E2E_DB_PORT ?? 55432),
  user: process.env.E2E_DB_USER ?? 'postgres',
  password: process.env.E2E_DB_PASS ?? 'test',
  database: process.env.E2E_DB_NAME ?? 'ecommerce',
});

// Users created here, so a request naming one carries that user's session (as the Next.js layer does).
const sessions = new Map<number, string>();

export async function api(path: string, body?: Record<string, any>, opts: { method?: string; token?: string } = {}) {
  const who = body?.userid ?? body?.userID;
  opts = { ...opts, token: opts.token ?? (who !== undefined ? sessions.get(Number(who)) : undefined) };
  const res = await fetch(`${API_URL}${path}`, {
    method: opts.method ?? (body ? 'POST' : 'GET'),
    headers: {
      'x-api-secret': API_SECRET,
      'content-type': 'application/json',
      ...(opts.token ? { 'x-user-token': opts.token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

let seq = 0;
const uid = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

/** The token public forms carry (the e2e server runs with BOT_MIN_SECONDS=0, so a fresh one is fine). */
export const formToken = async () => ({ form_token: (await api('/api/form-token')).data.token as string });

export interface TestUser { userid: number; token: string; email: string }

/** Signs up through the real API, so passwords, tokens and constraints are all genuine. */
export async function seedUser(role: 'customer' | 'admin' = 'customer', withAddress = true, verified = true): Promise<TestUser> {
  const id = uid();
  const phone = String(9_000_000_000 + Math.floor(Math.random() * 999_999_999)).slice(0, 10);
  const email = `e2e${id}@example.com`;
  const res = await api('/api/user/signup/false', {
    userName: `E2E User ${id}`, email, password: 'Passw0rd!Pass', mobile_number: phone, dob: '1990-01-01', ...(await formToken()),
  });
  if (res.status !== 200) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.data)}`);
  // Sign-up no longer returns a session (and a new account can't sign in until it confirms), so lift that and sign in.
  await db.query(`UPDATE users SET signup_unconfirmed = false WHERE email = $1`, [email]);
  const login = await api('/api/user/signin/false', { email, password: 'Passw0rd!Pass' });
  if (login.status !== 200) throw new Error(`signin failed: ${login.status} ${JSON.stringify(login.data)}`);
  const userid = JSON.parse(Buffer.from(login.data.token.split('.')[1], 'base64url').toString()).userID as number;
  sessions.set(userid, login.data.token);
  if (verified) await db.query(`UPDATE users SET email_verified_at = now() WHERE userid = $1`, [userid]);
  if (role === 'admin') await db.query(`UPDATE users SET role = 'admin' WHERE userid = $1`, [userid]);
  if (withAddress) {
    await db.query(
      `INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, is_default)
       VALUES ($1,'Home','E2E Tester','9876543210','1 Test Street','Apt 2','Testville','TS','India','110001',true)`, [userid]);
  }
  return { userid, token: login.data.token, email };
}

export interface TestProduct { productid: number; colorid: number; sizeid: number; title: string; price: number }

export async function seedProduct(o: { price?: number; stock?: number } = {}): Promise<TestProduct> {
  const price = o.price ?? 40;
  const title = `E2E Widget ${uid()}`;
  const p = await db.query(
    `INSERT INTO products (title, description, price, discount, stock) VALUES ($1,'e2e',$2,$2,$3) RETURNING productid`, [title, price, o.stock ?? 20]);
  const productid: number = p.rows[0].productid;
  await db.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount, sold) VALUES ($1,false,false,false,0)`, [productid]);
  await db.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,'/favicon.ico','widget',true)`, [productid]);
  const c = await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,'Red','bg-red-500') RETURNING colorid`, [productid]);
  const s = await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'M',true) RETURNING sizeid`, [productid]);
  return { productid, colorid: c.rows[0].colorid, sizeid: s.rows[0].sizeid, title, price };
}

export async function placeCodOrder(u: TestUser, p: TestProduct, couponCode?: string): Promise<number> {
  const res = await api('/api/payment-on-delivery/create-order', { userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, couponCode });
  if (res.status !== 200) throw new Error(`order failed: ${res.status} ${JSON.stringify(res.data)}`);
  return res.data.orderid;
}

export const adminApi = (admin: TestUser, path: string, body?: object, method?: string) => api(`/api/admin${path}`, body, { token: admin.token, method });

export async function deliver(admin: TestUser, orderid: number) {
  await adminApi(admin, `/orders/${orderid}/status`, { status: 'Shipped', trackingnumber: 'E2E-TRACK-1' }, 'PATCH');
  await adminApi(admin, `/orders/${orderid}/status`, { status: 'Delivered' }, 'PATCH');
}

export const loginAs = (ctx: BrowserContext, u: TestUser) =>
  ctx.addCookies([{ name: 'sessionhold', value: u.token, url: BASE_URL }]);

export const orderStatus = async (orderid: number) =>
  (await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0]?.orderstatus as string;
export const stockOf = async (productid: number) =>
  (await db.query(`SELECT stock FROM products WHERE productid = $1`, [productid])).rows[0].stock as number;

export async function cleanup() {
  // Everything these tests create: e2e accounts, guest accounts and anonymised (deleted) accounts.
  const mine = `SELECT userid FROM users WHERE email LIKE 'e2e%@example.com' OR is_guest OR deleted_at IS NOT NULL`;
  const myOrders = `SELECT orderid FROM orders WHERE userid IN (${mine})`;
  const mySellers = `SELECT seller_id FROM sellers WHERE userid IN (${mine})`;
  await db.query(`DELETE FROM orderitems WHERE orderid IN (${myOrders})`);
  await db.query(`DELETE FROM orderitems WHERE seller_id IN (${mySellers})`);
  await db.query(`DELETE FROM seller_payouts WHERE seller_id IN (${mySellers})`).catch(() => {});
  await db.query(`DELETE FROM products WHERE seller_id IN (${mySellers})`);
  await db.query(`DELETE FROM sellers WHERE seller_id IN (${mySellers})`);
  await db.query(`DELETE FROM orders WHERE orderid IN (${myOrders})`);
  await db.query(`DELETE FROM usercoupons WHERE userid IN (${mine})`);
  await db.query(`DELETE FROM wishlistitems WHERE userid IN (${mine})`);
  await db.query(`DELETE FROM savedpaymentcards WHERE userid IN (${mine})`).catch(() => {});
  await db.query(`DELETE FROM users WHERE userid IN (${mine})`);
  // The filter spec renames its widgets to E2EFILTER<timestamp> <price>, so match those too or they leak into the storefront.
  await db.query(`DELETE FROM products WHERE title LIKE 'E2E Widget %' OR title LIKE 'E2EFILTER%' OR title LIKE 'E2E Many %'`);
  await db.query(`DELETE FROM coupons WHERE code LIKE 'E2E%'`);
  await db.query(`DELETE FROM giftcards WHERE cardcode LIKE 'E2E%' OR cardname LIKE 'E2E%'`);
}

export async function seedGiftCard(balance: number): Promise<{ code: string; cardid: number }> {
  const code = `E2EGC-${uid()}`.toUpperCase();
  const r = await db.query(
    `INSERT INTO giftcards (cardname, cardcode, balance, currency, expirydate, status) VALUES ('E2E card', $1, $2, 'usd', CURRENT_DATE + 30, 'Active') RETURNING cardid`, [code, balance]);
  return { code, cardid: r.rows[0].cardid };
}
export const giftBalance = async (cardid: number) => Number((await db.query(`SELECT balance FROM giftcards WHERE cardid = $1`, [cardid])).rows[0].balance);
