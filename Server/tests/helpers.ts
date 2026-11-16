import { issueToken } from '../lib/auth';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../app';
import { client } from '../data/DB';
import { drainEmails, setTransport } from '../lib/mailer';
import { resetStripe } from './fakeStripe';
import { clearOverrides } from '../lib/config';

export const app = createApp();
export const db = client;

// Every user the tests create is registered here, so a request that names a user
// carries that user's session token, as the Next.js layer does in production.
// Attack tests pass an explicit (wrong) token instead.
const sessions = new Map<number, string>();

type Body = Record<string, any>;
function prepare(body: Body, token?: string): { body: Body; token?: string } {
  const out = { ...body };
  if (out.userIDToken) { token ??= out.userIDToken; delete out.userIDToken; }
  const who = out.userid ?? out.userID;
  if (!token && who !== undefined) token = sessions.get(Number(who));
  return { body: out, token };
}
function withAuth<T extends request.Test>(r: T, token?: string): T {
  r.set('x-api-secret', process.env.API_SECRET as string);
  if (token) r.set('x-user-token', token);
  return r;
}
export const api = {
  get: (url: string, token?: string) => withAuth(request(app).get(url), token),
  post: (url: string, body: Body = {}, token?: string) => { const p = prepare(body, token); return withAuth(request(app).post(url).send(p.body), p.token); },
  put: (url: string, body: Body = {}, token?: string) => { const p = prepare(body, token); return withAuth(request(app).put(url).send(p.body), p.token); },
  patch: (url: string, body: Body = {}, token?: string) => { const p = prepare(body, token); return withAuth(request(app).patch(url).send(p.body), p.token); },
  delete: (url: string, body: Body = {}, token?: string) => { const p = prepare(body, token); return withAuth(request(app).delete(url).send(p.body), p.token); },
};

/** Wipes everything orders touch so each test starts from a known state. */
export const resetData = async () => {
  await drainEmails(); // background notifications from the previous test must finish before tables are truncated
  // Order risk is scored after commit, fire-and-forget; let it finish or TRUNCATE deadlocks it.
  const { drainRiskScoring } = await import('../lib/risk');
  await drainRiskScoring();
  await db.query(`TRUNCATE orders, checkout_sessions, stripe_events, email_log, cartitems, usercoupons, wishlistitems,
                  abandoned_checkouts, expenses
                  RESTART IDENTITY CASCADE`);
  await db.query(`DELETE FROM seller_payouts`);
  await db.query(`DELETE FROM products WHERE title LIKE 'TEST %' OR title LIKE 'Copy of TEST %'`);
  await db.query(`DELETE FROM sellers WHERE userid IS NOT NULL OR company_name LIKE 'TEST %'`);
  await db.query(`DELETE FROM coupons WHERE code LIKE 'T\\_%'`);
  await db.query(`DELETE FROM giftcards WHERE cardcode LIKE 'TGC-%'`);
  await db.query(`DELETE FROM shipping_rates`);
  await db.query(`DELETE FROM currencies WHERE name LIKE 'TEST %'`);
  await db.query(`UPDATE currencies SET enabled = (code = 'USD'), rate = CASE code WHEN 'USD' THEN 1 WHEN 'EUR' THEN 0.92 WHEN 'JPY' THEN 150 WHEN 'GBP' THEN 0.79 ELSE rate END, source = 'manual'`);
  await db.query(`DELETE FROM tax_rates`);
  await db.query(`DELETE FROM settings`);
  await db.query(`UPDATE loyalty_settings SET spend_per_point = 1, point_value = 0.01, min_redeem = 100, expiry_days = 365,
                  silver_from = 500, gold_from = 2000, platinum_from = 5000`);
  await db.query(`DELETE FROM campaign_banners WHERE title LIKE 'TEST %'`);
  await db.query(`DELETE FROM page_views`);
  await db.query(`DELETE FROM search_log`);
  await db.query(`DELETE FROM pos_sales`);
  await db.query(`DELETE FROM delivery_zones WHERE name LIKE 'TEST %'`);
  await db.query(`DELETE FROM notification_settings`);
  await db.query(`DELETE FROM in_app_notifications`);
  await db.query(`DELETE FROM channel_messages`);
  await db.query(`DELETE FROM ai_chat_messages`);
  clearOverrides();
  await db.query(`DELETE FROM admin_audit_log`);
  await db.query(`DELETE FROM cart_reminders`);
  // Every address the tests sign people up with. Anything else in the table is real data and must stay.
  await db.query(`DELETE FROM users WHERE email LIKE '%@test.local' OR email LIKE '%@example.com' OR email LIKE '%@gmail.test'`);
  await db.query(`DELETE FROM products WHERE title LIKE 'TEST %' OR title LIKE 'Copy of TEST %'`);
  resetStripe();
  setTransport(undefined);
  delete process.env.SMTP_HOST;
  delete process.env.FREE_SHIPPING_THRESHOLD;
  delete process.env.TAX_RATE_PERCENT;
};

export const flushEmails = () => drainEmails();

let n = 0;
export const makeUser = async (role: 'customer' | 'admin' = 'customer', withAddress = true, password = 'x') => {
  const i = `${Date.now()}${++n}`;
  const { rows } = await db.query(
    `INSERT INTO users (username, email, password, mobile_number, dob, role, email_verified_at)
     VALUES ($1, $2, $3, $4, '2000-01-01', $5, now()) RETURNING userid`,
    [`Test User ${i}`, `u${i}@test.local`, password === 'x' ? 'x' : bcrypt.hashSync(password, 4), i.slice(-10).padStart(10, '1'), role]);
  const userid: number = rows[0].userid;
  if (withAddress) {
    await db.query(
      `INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, city, state, country, postalcode, is_default)
       VALUES ($1,'Home','Test','1234567890','1 Test St','Testville','TS','US','12345',true)`, [userid]);
  }
  const token = await issueToken(userid, '1h');
  sessions.set(userid, token);
  return { userid, token, email: `u${i}@test.local` };
};

export const makeProduct = async (o: { price?: number; stock?: number; sizeInStock?: boolean; variants?: boolean; sellerId?: number } = {}) => {
  const price = o.price ?? 50;
  const { rows } = await db.query(
    `INSERT INTO products (title, description, price, discount, stock, seller_id) VALUES ($1,'d',$2,$2,$3,$4) RETURNING productid`,
    [`TEST Product ${++n}`, price, o.stock ?? 10, o.sellerId ?? null]);
  const productid: number = rows[0].productid;
  await db.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount, sold) VALUES ($1,false,false,false,0)`, [productid]);
  await db.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,'/x.png','x',true)`, [productid]);
  if (o.variants === false) return { productid, colorid: 0, sizeid: 0, price };
  const color = await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,'Red','bg-red-500') RETURNING colorid`, [productid]);
  const size = await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'M',$2) RETURNING sizeid`, [productid, o.sizeInStock ?? true]);
  return { productid, colorid: color.rows[0].colorid as number, sizeid: size.rows[0].sizeid as number, price };
};

export const addToCart = (userid: number, p: { productid: number; colorid: number; sizeid: number }, quantity = 1) =>
  db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,$3,$4,$5)`,
    [userid, p.productid, quantity, p.sizeid, p.colorid]);

export const makeCoupon = async (o: Partial<{
  code: string; pct: number; max: number | null; min: number | null; active: boolean; isPublic: boolean;
  validfrom: string | null; validuntil: string | null; limit: number | null; freeShipping: boolean;
}> = {}) => {
  const code = o.code ?? `T_${Date.now()}${++n}`;
  const { rows } = await db.query(
    `INSERT INTO coupons (code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil,
                          active, is_public, usage_limit, free_shipping)
     VALUES ($1,'t',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING couponid`,
    [code, o.pct ?? 10, o.max ?? null, o.min ?? null, o.validfrom ?? null, o.validuntil ?? null,
      o.active ?? true, o.isPublic ?? true, o.limit ?? null, o.freeShipping ?? false]);
  return { code, couponid: rows[0].couponid as number };
};

export const stockOf = async (productid: number): Promise<number> =>
  (await db.query(`SELECT stock FROM products WHERE productid = $1`, [productid])).rows[0].stock;

export const orderRow = async (orderid: number) => {
  const o = await db.query(`SELECT * FROM orders WHERE orderid = $1`, [orderid]);
  const p = await db.query(`SELECT * FROM payments WHERE orderid = $1`, [orderid]);
  return { order: o.rows[0], payment: p.rows[0] };
};

export const emailsSent = async () => (await db.query(`SELECT template, status, recipient FROM email_log ORDER BY emailid`)).rows;

let gn = 0;
export const makeGiftCard = async (balance: number, over: { status?: string; expiry?: string; currency?: string } = {}) => {
  const code = `TGC-${Date.now()}-${++gn}`;
  const { rows } = await db.query(
    `INSERT INTO giftcards (cardname, cardcode, balance, currency, expirydate, status)
     VALUES ('Test card', $1, $2, $3, COALESCE($4::date, CURRENT_DATE + 365), $5) RETURNING cardid`,
    [code, balance, over.currency ?? 'usd', over.expiry ?? null, over.status ?? 'Active']);
  return { cardid: rows[0].cardid as number, code };
};
export const giftBalance = async (cardid: number) => Number((await db.query(`SELECT balance FROM giftcards WHERE cardid = $1`, [cardid])).rows[0].balance);
