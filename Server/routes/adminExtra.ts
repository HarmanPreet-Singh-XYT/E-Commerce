import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from 'express-validator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { randomInt } from 'crypto';
import { getConfig } from '../lib/config';
import { badRequest } from '../lib/http';

/** Mounted inside the admin router, so every route here is already behind requireAdmin + the audit log. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const id = (where: 'params' | 'body' = 'params') => ({ in: [where as 'params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const });
const str = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isString: true as const, trim: true as const, isLength: { options: { min, max } } });
const bool = (opt = true) => ({ in: ['body' as const], ...(opt ? { optional: true as const } : {}), isBoolean: true as const, toBoolean: true as const });

// ---------------------------------------------------------------------- customers
router.get('/customers', checkSchema({
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const { q, page = 1 } = matchedData(req);
  const args: unknown[] = [];
  let where = `WHERE NOT u.is_guest AND u.deleted_at IS NULL`;
  if (q) { args.push(`%${q}%`); where += ` AND (u.email ILIKE $1 OR u.username ILIKE $1)`; }
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM users u ${where}`, args)).rows[0].n;
    const rows = (await client.query(
      `SELECT u.userid, u.username, u.email, u.role, u.createdat, (u.email_verified_at IS NOT NULL) AS verified, COALESCE(u.promotional, false) AS promotional, (u.disabled_at IS NOT NULL) AS disabled,
              COUNT(o.orderid) FILTER (WHERE o.orderstatus NOT IN ('Failed','Cancelled'))::int AS orders,
              COALESCE(SUM(o.totalamount) FILTER (WHERE o.orderstatus NOT IN ('Failed','Cancelled')), 0) AS spent,
              MAX(o.createdat) AS last_order
       FROM users u LEFT JOIN orders o ON o.userid = u.userid ${where}
       GROUP BY u.userid ORDER BY u.createdat DESC LIMIT 25 OFFSET ${(page - 1) * 25}`, args)).rows;
    res.json({ page, limit: 25, total, customers: rows });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------------- exports
/** Spreadsheet apps run cells starting with = + - @ as formulas, so a hostile name could execute; prefix them with '. */
export const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const sendCsv = (res: Response, name: string, header: string[], rows: unknown[][]) => {
  const body = [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  res.status(200).set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store' }).send('﻿' + body);
};

router.get('/export/orders.csv', async (_req, res) => {
  try {
    const { rows } = await client.query(
      `SELECT o.orderid, o.createdat, o.orderstatus, u.username, COALESCE(o.contact_email, u.email) AS email, p.paymentmethod, p.paymentstatus,
              o.subtotal, o.discount_amount, s.shippingcost, o.tax_amount, o.totalamount, o.gift_card_amount, p.refunded_amount, o.coupon_code, s.carrier, s.trackingnumber
       FROM orders o JOIN users u ON u.userid = o.userid JOIN payments p ON p.orderid = o.orderid LEFT JOIN shipping s ON s.orderid = o.orderid ORDER BY o.createdat DESC LIMIT 50000`);
    sendCsv(res, 'orders', ['order_id', 'placed_at', 'status', 'customer', 'email', 'payment_method', 'payment_status', 'subtotal', 'discount', 'shipping', 'tax', 'total', 'gift_card', 'refunded', 'coupon', 'carrier', 'tracking'],
      rows.map(r => [r.orderid, r.createdat, r.orderstatus, r.username, r.email, r.paymentmethod, r.paymentstatus, r.subtotal, r.discount_amount, r.shippingcost, r.tax_amount, r.totalamount, r.gift_card_amount, r.refunded_amount, r.coupon_code, r.carrier, r.trackingnumber]));
  } catch (err) { fail(res, err); }
});
router.get('/export/customers.csv', async (_req, res) => {
  try {
    const { rows } = await client.query(
      `SELECT u.userid, u.username, u.email, u.createdat, (u.email_verified_at IS NOT NULL) AS verified, COALESCE(u.promotional,false) AS marketing_opt_in,
              COUNT(o.orderid) FILTER (WHERE o.orderstatus NOT IN ('Failed','Cancelled'))::int AS orders,
              COALESCE(SUM(o.totalamount) FILTER (WHERE o.orderstatus NOT IN ('Failed','Cancelled')),0) AS spent
       FROM users u LEFT JOIN orders o ON o.userid = u.userid WHERE NOT u.is_guest AND u.deleted_at IS NULL GROUP BY u.userid ORDER BY u.createdat DESC LIMIT 50000`);
    sendCsv(res, 'customers', ['id', 'name', 'email', 'joined', 'email_verified', 'marketing_opt_in', 'orders', 'total_spent'], rows.map(r => [r.userid, r.username, r.email, r.createdat, r.verified, r.marketing_opt_in, r.orders, r.spent]));
  } catch (err) { fail(res, err); }
});
router.get('/export/products.csv', async (_req, res) => {
  try {
    const { rows } = await client.query(
      `SELECT p.productid, p.title, c.maincategory, c.name AS category, p.price, p.discount, p.stock, COALESCE(pp.sold,0) AS sold, (p.archived_at IS NOT NULL) AS archived
       FROM products p LEFT JOIN categories c ON c.categoryid = p.categoryid LEFT JOIN productparams pp ON pp.productid = p.productid ORDER BY p.productid`);
    sendCsv(res, 'products', ['id', 'title', 'section', 'category', 'list_price', 'selling_price', 'stock', 'sold', 'archived'], rows.map(r => [r.productid, r.title, r.maincategory, r.category, r.price, r.discount, r.stock, r.sold, r.archived]));
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- gift cards
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L: read aloud or copied from an email
const newGiftCode = () => 'GC-' + Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

router.get('/gift-cards', async (_req, res) => {
  try {
    const { rows } = await client.query(
      `SELECT g.cardid, g.cardname, g.cardcode, g.balance, g.currency, g.expirydate, g.status, g.recipientemail, g.createdat,
              COALESCE(SUM(o.gift_card_amount) FILTER (WHERE NOT o.gift_restored), 0) AS spent
       FROM giftcards g LEFT JOIN orders o ON o.gift_card_id = g.cardid
       GROUP BY g.cardid ORDER BY g.createdat DESC NULLS LAST, g.cardid DESC LIMIT 500`);
    res.json({ giftCards: rows });
  } catch (err) { fail(res, err); }
});

router.post('/gift-cards', checkSchema({
  name: str(1, 100, true), amount: { in: ['body'], isFloat: { options: { min: 1, max: 10000 } }, toFloat: true },
  expiresOn: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
  recipientEmail: { in: ['body'], optional: { options: { values: 'falsy' } }, isEmail: true, isLength: { options: { max: 100 } } },
  message: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  const expiry = d.expiresOn ?? new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  if (expiry < new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'The expiry date has already passed', fields: ['expiresOn'] });
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newGiftCode();
      const r = await client.query(
        `INSERT INTO giftcards (cardname, cardcode, balance, currency, expirydate, recipientemail, message, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active') ON CONFLICT DO NOTHING RETURNING cardid, cardcode`,
        [d.name ?? 'Gift card', code, Math.round(d.amount * 100) / 100, getConfig().currency, expiry, d.recipientEmail ?? null, d.message ?? null]);
      if (r.rows[0]) return res.status(201).json({ cardid: r.rows[0].cardid, code: r.rows[0].cardcode });
    }
    res.status(500).json({ error: 'Could not generate a unique code, try again' });
  } catch (err) { fail(res, err); }
});

router.patch('/gift-cards/:id', checkSchema({ id: id(), active: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE giftcards SET status = $2 WHERE cardid = $1 RETURNING cardid`, [d.id, d.active ? 'Active' : 'Disabled']);
    if (!r.rows[0]) return res.status(404).json({ error: 'Gift card not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
