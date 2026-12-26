import express, { Request, Response } from 'express';
import { addCurrency, allCurrencies, baseCode, refreshRates, updateCurrency } from '../lib/currency';
import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { eraseAccount, issueEmailVerification } from '../lib/account';
import { PHONE_RE } from '../validators/addressRules';
import { IMAGE_REF_MESSAGE, isImageRef, removeUploadIfOrphan, uploadHandlers } from '../lib/uploads';
import { resendEmail } from '../lib/mailer';
import { SETTINGS, SettingKey, TEXT_SETTINGS, TextSettingKey, getConfig, getTextSetting, hasOverride, setOverride } from '../lib/config';

/**
 * Everything else an admin needs to run the shop: storefront content (banners, blog, deals), review moderation,
 * customer accounts, coupon/gift-card editing, store settings, sellers and the activity logs.
 * Mounted inside the admin router, so every route is already behind requireAdmin + the audit log.
 */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const id = (where: 'params' | 'body' = 'params') => ({ in: [where as 'params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const });
const str = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isString: true as const, trim: true as const, isLength: { options: { min, max } } });
const optStr = (max: number) => ({ in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max } } });
const num = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isFloat: { options: { min, max } }, toFloat: true as const });
const int = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isInt: { options: { min, max } }, toInt: true as const });
/** An uploaded picture (/uploads/…) or a full http(s) link. */
const imageRef = (opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'falsy' as const } } } : {}), custom: { options: isImageRef }, errorMessage: IMAGE_REF_MESSAGE });
const url = (opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'falsy' as const } } } : {}), isURL: { options: { protocols: ['http', 'https'], require_protocol: true } }, isLength: { options: { max: 255 } }, errorMessage: 'Enter a full http(s) link' });
/** A site-relative path or a full http(s) link. */
const link = { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 255 } }, matches: { options: /^(\/(?!\/)[^\s]*|https?:\/\/[^\s]+)$/ }, errorMessage: 'Use a path like /categories/men or a full http(s) link' };
const pageOf = (p?: number) => ({ page: p ?? 1, limit: 25, offset: ((p ?? 1) - 1) * 25 });
const pageQ = { in: ['query' as const], optional: true as const, isInt: { options: { min: 1, max: 1_000_000 } }, toInt: true as const };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };

// Admin image uploads (banners, blog pictures, product photos).
router.post('/uploads/image', ...uploadHandlers);

// ================================================================ banners
const bannerFields = {
  active: { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const },
  toptitle: str(1, 255), middletitle: str(1, 255), bottomtitle: str(1, 255), imglink: imageRef(), startprice: num(0, 1_000_000), buttontitle: str(1, 255), redirect_link: link,
};
router.get('/banners', async (_req, res) => {
  try { res.json({ banners: (await client.query(`SELECT * FROM banners ORDER BY bannerid`)).rows }); } catch (err) { fail(res, err); }
});
router.post('/banners', checkSchema(bannerFields), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO banners (toptitle, middletitle, bottomtitle, imglink, startprice, buttontitle, redirect_link, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [d.toptitle, d.middletitle, d.bottomtitle, d.imglink, d.startprice, d.buttontitle, d.redirect_link ?? '', d.active ?? true]);
    res.status(201).json({ banner: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.patch('/banners/:id', checkSchema({ id: id(), ...Object.fromEntries(Object.entries(bannerFields).map(([k, v]) => [k, { ...v, optional: { options: { values: 'undefined' } } }])) } as any), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE banners SET toptitle = COALESCE($2, toptitle), middletitle = COALESCE($3, middletitle), bottomtitle = COALESCE($4, bottomtitle), imglink = COALESCE($5, imglink),
              startprice = COALESCE($6, startprice), buttontitle = COALESCE($7, buttontitle), redirect_link = COALESCE($8, redirect_link), active = COALESCE($9, active), updatedat = CURRENT_TIMESTAMP
       WHERE bannerid = $1 RETURNING *`,
      [d.id, d.toptitle ?? null, d.middletitle ?? null, d.bottomtitle ?? null, d.imglink ?? null, d.startprice ?? null, d.buttontitle ?? null, d.redirect_link ?? null, d.active ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Banner not found' });
    res.json({ banner: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/banners/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`DELETE FROM banners WHERE bannerid = $1 RETURNING imglink`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Banner not found' });
    await removeUploadIfOrphan(r.rows[0].imglink);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ blog articles
const articleFields = { category: optStr(24), title: str(1, 255), imglink: imageRef(true), imgalt: optStr(255), author: str(1, 100), content: str(1, 100_000) };
router.get('/articles', async (_req, res) => {
  try { res.json({ articles: (await client.query(`SELECT article_id, category, title, imglink, imgalt, author, published_date, content FROM articles ORDER BY published_date DESC NULLS LAST, article_id DESC`)).rows }); } catch (err) { fail(res, err); }
});
router.post('/articles', checkSchema(articleFields), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO articles (category, title, imglink, imgalt, author, content) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [d.category ?? null, d.title, d.imglink ?? null, d.imgalt ?? null, d.author, d.content]);
    res.status(201).json({ article: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.patch('/articles/:id', checkSchema({ id: id(), ...Object.fromEntries(Object.entries(articleFields).map(([k, v]) => [k, { ...v, optional: { options: { values: 'undefined' } } }])) } as any), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE articles SET category = COALESCE($2, category), title = COALESCE($3, title), imglink = COALESCE($4, imglink), imgalt = COALESCE($5, imgalt),
              author = COALESCE($6, author), content = COALESCE($7, content) WHERE article_id = $1 RETURNING *`,
      [d.id, d.category ?? null, d.title ?? null, d.imglink ?? null, d.imgalt ?? null, d.author ?? null, d.content ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Article not found' });
    res.json({ article: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/articles/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`DELETE FROM articles WHERE article_id = $1 RETURNING imglink`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Article not found' });
    await removeUploadIfOrphan(r.rows[0].imglink);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ deals
const dealFields = { productid: int(1, 2_147_483_647), end_time: { in: ['body' as const], isISO8601: true as const }, available: int(0, 1_000_000), sold: int(0, 1_000_000, true) };
router.get('/deals', async (_req, res) => {
  try {
    res.json({ deals: (await client.query(
      `SELECT d.dealid, d.productid, p.title, d.end_time, d.sold, d.available, (d.end_time > NOW()) AS live
       FROM deals d JOIN products p ON p.productid = d.productid ORDER BY d.end_time DESC`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/deals', checkSchema(dealFields), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if (!(await client.query(`SELECT 1 FROM products WHERE productid = $1 AND archived_at IS NULL`, [d.productid])).rowCount) return res.status(404).json({ error: 'Product not found' });
    const r = await client.query(`INSERT INTO deals (productid, end_time, sold, available) VALUES ($1,$2,$3,$4) RETURNING *`, [d.productid, d.end_time, d.sold ?? 0, d.available]);
    res.status(201).json({ deal: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23503') return res.status(404).json({ error: 'Product not found' });
    fail(res, err);
  }
});
router.patch('/deals/:id', checkSchema({ id: id(), end_time: { ...dealFields.end_time, optional: true }, available: int(0, 1_000_000, true), sold: int(0, 1_000_000, true) } as any), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE deals SET end_time = COALESCE($2, end_time), available = COALESCE($3, available), sold = COALESCE($4, sold) WHERE dealid = $1 RETURNING *`,
      [d.id, d.end_time ?? null, d.available ?? null, d.sold ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Deal not found' });
    res.json({ deal: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/deals/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`DELETE FROM deals WHERE dealid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Deal not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ review moderation
router.get('/reviews', checkSchema({
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  rating: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 5 } }, toInt: true },
  page: pageQ,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { q, rating, page } = matchedData(req);
  const { limit, offset } = pageOf(page);
  const args: unknown[] = [];
  const where: string[] = [];
  if (q) { args.push(`%${q}%`); where.push(`(r.title ILIKE $${args.length} OR r.comment ILIKE $${args.length} OR u.username ILIKE $${args.length} OR p.title ILIKE $${args.length})`); }
  if (rating) { args.push(rating); where.push(`r.rating = $${args.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM reviews r JOIN users u ON u.userid = r.userid JOIN products p ON p.productid = r.productid ${w}`, args)).rows[0].n;
    const rows = (await client.query(
      `SELECT r.reviewid, r.productid, p.title AS product, r.rating, r.title, r.comment, r.reply_text, r.replied_at, u.username, u.email, r.createdat
       FROM reviews r JOIN users u ON u.userid = r.userid JOIN products p ON p.productid = r.productid ${w}
       ORDER BY r.createdat DESC, r.reviewid DESC LIMIT ${limit} OFFSET ${offset}`, args)).rows;
    res.json({ page: page ?? 1, limit, total, reviews: rows });
  } catch (err) { fail(res, err); }
});
// One public reply from the store; sending an empty body removes it.
router.post('/reviews/:id/reply', checkSchema({
  id: id(), reply: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 2000 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  const reply = (d.reply ?? '').toString().trim();
  try {
    const r = await client.query(
      `UPDATE reviews SET reply_text = $2, replied_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END, replied_by = $3 WHERE reviewid = $1 RETURNING reviewid, reply_text, replied_at`,
      [d.id, reply || null, reply ? req.adminId : null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Review not found' });
    res.json({ review: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.delete('/reviews/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    await withTransaction(async conn => {
      const r = await conn.query(`DELETE FROM reviews WHERE reviewid = $1 RETURNING productid`, [matchedData(req).id]);
      if (!r.rows[0]) throw new CheckoutError('NOT_FOUND', 'Review not found');
      // Keep the product's average in step with what is left.
      await conn.query(`UPDATE productparams SET stars = COALESCE((SELECT AVG(rating) FROM reviews WHERE productid = $1), 0) WHERE productid = $1`, [r.rows[0].productid]);
    });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ customer accounts
router.get('/customers/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const uid = matchedData(req).id;
  try {
    const u = (await client.query(
      `SELECT userid, username, email, mobile_number, dob, role, createdat, (email_verified_at IS NOT NULL) AS verified, COALESCE(promotional,false) AS promotional,
              (disabled_at IS NOT NULL) AS disabled, disabled_at, (totp_enabled_at IS NOT NULL) AS two_factor
       FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [uid])).rows[0];
    if (!u) return res.status(404).json({ error: 'Customer not found' });
    const [addresses, orders, coupons] = await Promise.all([
      client.query(`SELECT addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, is_default FROM addresses WHERE userid = $1 AND deleted_at IS NULL ORDER BY is_default DESC, addressid`, [uid]),
      client.query(`SELECT orderid, createdat, orderstatus, totalamount FROM orders WHERE userid = $1 ORDER BY createdat DESC LIMIT 50`, [uid]),
      client.query(`SELECT c.couponid, c.code FROM usercoupons uc JOIN coupons c ON c.couponid = uc.couponid WHERE uc.userid = $1`, [uid]),
    ]);
    res.json({ customer: u, addresses: addresses.rows, orders: orders.rows, coupons: coupons.rows });
  } catch (err) { fail(res, err); }
});

router.patch('/customers/:id/role', checkSchema({ id: id(), role: { in: ['body'], isIn: { options: [['customer', 'support', 'admin']] } } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (d.id === req.adminId) return res.status(400).json({ error: 'You cannot change your own role. Ask another admin.' });
  try {
    const r = await client.query(`UPDATE users SET role = $2 WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL RETURNING userid`, [d.id, d.role]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Customer not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// For someone who lost their phone and their recovery codes: switches their two-step sign-in off (they sign out everywhere).
router.post('/customers/:id/reset-2fa', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(
      `UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = NULL, token_version = token_version + 1
       WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL AND totp_enabled_at IS NOT NULL RETURNING userid`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'That customer has not turned on two-step sign-in.' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/customers/:id/disabled', checkSchema({ id: id(), disabled: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (d.id === req.adminId) return res.status(400).json({ error: 'You cannot disable your own account.' });
  try {
    const u = (await client.query(`SELECT role FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [d.id])).rows[0];
    if (!u) return res.status(404).json({ error: 'Customer not found' });
    if (d.disabled && (u.role === 'admin' || u.role === 'support')) return res.status(400).json({ error: 'Remove staff rights before disabling this account.' });
    // Bumping token_version signs the person out everywhere straight away.
    await client.query(`UPDATE users SET disabled_at = CASE WHEN $2 THEN now() ELSE NULL END, token_version = token_version + CASE WHEN $2 THEN 1 ELSE 0 END WHERE userid = $1`, [d.id, d.disabled]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/customers/:id/resend-verification', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const u = (await client.query(`SELECT email_verified_at FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [matchedData(req).id])).rows[0];
    if (!u) return res.status(404).json({ error: 'Customer not found' });
    if (u.email_verified_at) return res.status(400).json({ error: 'This email address is already verified.' });
    await issueEmailVerification(matchedData(req).id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ coupons and gift cards: edit / delete
const couponEdit = {
  id: id(),
  description: { in: ['body' as const], optional: true as const, isString: true as const, trim: true as const, isLength: { options: { max: 255 } } },
  discounttype: { in: ['body' as const], optional: true as const, isIn: { options: [['percentage', 'fixed', 'free_shipping']] } },
  discountpercentage: num(0, 100, true),
  discountamount: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isFloat: { options: { min: 0, max: 99_999_999 } }, toFloat: true as const },
  label: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 40 } } },
  maxdiscountamount: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isFloat: { options: { min: 0 } }, toFloat: true as const },
  minpurchaseamount: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isFloat: { options: { min: 0 } }, toFloat: true as const },
  validfrom: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isISO8601: true as const },
  validuntil: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isISO8601: true as const },
  usage_limit: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isInt: { options: { min: 1 } }, toInt: true as const },
  is_public: { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const },
  free_shipping: { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const },
};
router.put('/coupons/:id', checkSchema(couponEdit as any), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req, { includeOptionals: false });
  const body = req.body ?? {};
  // Fields sent as null clear the limit; fields left out stay as they are.
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  for (const f of ['description', 'discounttype', 'discountpercentage', 'discountamount', 'label', 'maxdiscountamount', 'minpurchaseamount', 'validfrom', 'validuntil', 'usage_limit', 'is_public', 'free_shipping']) {
    if (body[f] === undefined) continue;
    args.push(body[f] === null ? null : d[f]);
    sets.push(`${f} = $${args.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const cur = (await client.query(`SELECT used_count FROM coupons WHERE couponid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Coupon not found' });
    if (d.usage_limit != null && d.usage_limit < cur.used_count) return res.status(400).json({ error: `It has already been used ${cur.used_count} times, so the limit cannot be lower than that.` });
    const r = await client.query(`UPDATE coupons SET ${sets.join(', ')}, updatedat = CURRENT_TIMESTAMP WHERE couponid = $1 RETURNING *`, args);
    res.json({ coupon: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/coupons/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const cid = matchedData(req).id;
  try {
    await withTransaction(async conn => {
      await conn.query(`DELETE FROM usercoupons WHERE couponid = $1`, [cid]);
      const r = await conn.query(`DELETE FROM coupons WHERE couponid = $1`, [cid]);
      if (!r.rowCount) throw new CheckoutError('NOT_FOUND', 'Coupon not found');
    });
    res.json({ ok: true });
  } catch (err: any) {
    if (err.code === '23503') return res.status(409).json({ error: 'This coupon is referenced elsewhere. Deactivate it instead.' });
    fail(res, err);
  }
});

router.put('/gift-cards/:id', checkSchema({
  id: id(), name: str(1, 100, true),
  expiresOn: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
  recipientEmail: { in: ['body'], optional: { options: { values: 'falsy' } }, isEmail: true, isLength: { options: { max: 100 } } },
  message: { in: ['body'], optional: { options: { values: 'undefined' } }, isString: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const hasMessage = (req.body as Record<string, unknown>)?.message !== undefined;
    const r = await client.query(
      `UPDATE giftcards SET cardname = COALESCE($2, cardname), expirydate = COALESCE($3::date, expirydate), recipientemail = COALESCE($4, recipientemail),
              message = CASE WHEN $6 THEN NULLIF($5, '') ELSE message END, updatedat = CURRENT_TIMESTAMP
       WHERE cardid = $1 RETURNING cardid`, [d.id, d.name ?? null, d.expiresOn ?? null, d.recipientEmail ?? null, d.message ?? null, hasMessage]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Gift card not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.post('/gift-cards/:id/adjust', checkSchema({ id: id(), delta: num(-10000, 10000) }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  const delta = Math.round(d.delta * 100) / 100;
  if (!delta) return res.status(400).json({ error: 'Enter an amount to add or remove' });
  try {
    const r = await client.query(`UPDATE giftcards SET balance = balance + $2, updatedat = CURRENT_TIMESTAMP WHERE cardid = $1 AND balance + $2 >= 0 RETURNING balance`, [d.id, delta]);
    if (!r.rows[0]) {
      const exists = (await client.query(`SELECT 1 FROM giftcards WHERE cardid = $1`, [d.id])).rowCount;
      return exists ? res.status(400).json({ error: 'That would take the balance below zero' }) : res.status(404).json({ error: 'Gift card not found' });
    }
    res.json({ balance: Number(r.rows[0].balance) });
  } catch (err) { fail(res, err); }
});

// ================================================================ currencies
router.get('/currencies', async (_req, res) => {
  try { res.json({ base: baseCode(), markup: getConfig().fxMarkupPercent, currencies: (await allCurrencies()).map(c => ({ ...c, effective_rate: c.code === baseCode() ? 1 : Number((c.rate * (1 + getConfig().fxMarkupPercent / 100)).toPrecision(10)) })) }); }
  catch (err) { fail(res, err); }
});
const rateField = { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, isFloat: { options: { min: 0.000001, max: 1_000_000 } }, toFloat: true as const, errorMessage: 'The rate must be a positive number' };
router.put('/currencies/:code', checkSchema({
  code: { in: ['params'], matches: { options: /^[A-Za-z]{3}$/ } }, rate: rateField,
  enabled: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  name: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 2, max: 60 } } },
  decimals: { in: ['body'], optional: true, isIn: { options: [[0, 2]] }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { res.json({ currency: await updateCurrency(d.code, d) }); } catch (err) { fail(res, err); }
});
router.post('/currencies', checkSchema({
  code: { in: ['body'], matches: { options: /^[A-Za-z]{3}$/ }, errorMessage: 'Use the 3-letter currency code, for example CZK' },
  name: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 60 } } },
  rate: { ...rateField, optional: false }, decimals: { in: ['body'], optional: true, isIn: { options: [[0, 2]] }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await addCurrency(d.code, d.name, d.rate, d.decimals ?? 2); res.status(201).json({ ok: true }); } catch (err) { fail(res, err); }
});
router.post('/currencies/refresh', async (_req: Request, res: Response) => {
  try { res.json(await refreshRates()); } catch (err) { fail(res, err); }
});

// ================================================================ store settings
const BOUNDS: Record<SettingKey, { min: number; max: number; int?: boolean; nullable?: boolean }> = {
  shippingFlat: { min: 0, max: 100_000 },
  freeShippingThreshold: { min: 0, max: 10_000_000, nullable: true },
  codFee: { min: 0, max: 100_000 },
  taxRatePercent: { min: 0, max: 100 },
  taxReducedPercent: { min: 0, max: 100 },
  riskMediumThreshold: { min: 0, max: 100, int: true },
  riskHighThreshold: { min: 0, max: 100, int: true },
  riskHoldThreshold: { min: 0, max: 100, int: true },
  returnWindowDays: { min: 0, max: 365, int: true },
  lowStockThreshold: { min: 0, max: 100_000, int: true },
  deliveryDays: { min: 0, max: 90, int: true },
  commissionPercent: { min: 0, max: 100 },
  fxMarkupPercent: { min: 0, max: 20 },
  newsletterDoubleOptIn: { min: 0, max: 1, int: true },
  vendorRegistrationOpen: { min: 0, max: 1, int: true },
  vendorRequirePlan: { min: 0, max: 1, int: true },
  affiliateCommissionPercent: { min: 0, max: 100 },
  affiliateCookieDays: { min: 1, max: 3650, int: true },
  referralRewardCredit: { min: 0, max: 100_000 },
  referralFriendCredit: { min: 0, max: 100_000 },
  referralMinOrder: { min: 0, max: 1_000_000 },
  storeCreditMaxPercent: { min: 0, max: 100 },
  maintenanceMode: { min: 0, max: 1, int: true },
  settlementScheduleDays: { min: 0, max: 365, int: true },
};
const settingsView = () => {
  const cfg = getConfig();
  return Object.fromEntries((Object.keys(SETTINGS) as SettingKey[]).map(k => {
    const v = cfg[k] as unknown;
    return [k, {
      // Booleans are edited as 1/0 in the admin form.
      value: v === Infinity ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v,
      source: hasOverride(k) ? 'admin' : process.env[SETTINGS[k]] !== undefined && process.env[SETTINGS[k]] !== '' ? 'environment' : 'default',
    }];
  }));
};
const textView = () => Object.fromEntries((Object.keys(TEXT_SETTINGS) as TextSettingKey[]).map(k => [k, {
  value: getTextSetting(k),
  source: hasOverride(k) ? 'admin' : process.env[TEXT_SETTINGS[k]] !== undefined && process.env[TEXT_SETTINGS[k]] !== '' ? 'environment' : 'default',
}]));
router.get('/settings', (_req, res) => { res.json({ settings: settingsView(), text: textView(), currency: getConfig().currency }); });
router.put('/settings', async (req: Request, res: Response) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const todo: [string, string | null][] = [];
  for (const k of Object.keys(body)) {
    const v = body[k];
    if (Object.hasOwn(TEXT_SETTINGS, k)) {
      // Free-text settings (the announcement bar). null clears it back to the environment value.
      if (v === null) { todo.push([k, null]); continue; }
      if (typeof v !== 'string' || v.length > 500) return res.status(400).json({ error: `${k} must be text up to 500 characters`, fields: [k] });
      todo.push([k, v.trim()]);
      continue;
    }
    if (!Object.hasOwn(SETTINGS, k)) return res.status(400).json({ error: `Unknown setting "${k}"`, fields: [k] });
    const key = k as SettingKey;
    const b = BOUNDS[key];
    if (v === null) { todo.push([key, null]); continue; } // back to the environment value
    if (v === '' && b.nullable) { todo.push([key, '']); continue; } // blank = "never" for the free-shipping threshold
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n) || n < b.min || n > b.max || (b.int && !Number.isInteger(n))) {
      return res.status(400).json({ error: `${key} must be ${b.int ? 'a whole number' : 'a number'} between ${b.min} and ${b.max}`, fields: [key] });
    }
    todo.push([key, String(n)]);
  }
  try {
    await withTransaction(async conn => {
      for (const [k, v] of todo) {
        if (v === null) await conn.query(`DELETE FROM settings WHERE key = $1`, [k]);
        else await conn.query(`INSERT INTO settings (key, value, updated_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [k, v]);
      }
    });
    for (const [k, v] of todo) setOverride(k, v);
    res.json({ settings: settingsView(), text: textView() });
  } catch (err) { fail(res, err); }
});

// ================================================================ sellers
const sellerFields = { company_name: str(1, 255), name: optStr(100), business_description: optStr(2000), payout_details: optStr(1000), email: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isEmail: true as const, isLength: { options: { max: 100 } } }, phone_number: optStr(20), store_url: url(true) };
router.get('/sellers', async (_req, res) => {
  try {
    res.json({ sellers: (await client.query(
      `SELECT s.seller_id, s.company_name, s.name, s.email, s.phone_number, s.store_url, s.status, s.applied_at, (s.userid IS NOT NULL) AS has_account,
              s.commission_percent, COUNT(p.productid)::int AS products
       FROM sellers s LEFT JOIN products p ON p.seller_id = s.seller_id GROUP BY s.seller_id
       ORDER BY (s.status = 'pending') DESC, s.company_name LIMIT 1000`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/sellers', checkSchema(sellerFields), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    // The legacy column is NOT NULL, but sellers never sign in here: store an unusable random hash.
    const r = await client.query(
      `INSERT INTO sellers (company_name, name, email, phone_number, store_url, business_description, payout_details, password, join_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_DATE) RETURNING seller_id`,
      [d.company_name, d.name ?? null, d.email ?? null, d.phone_number ?? null, d.store_url ?? null, d.business_description ?? null, d.payout_details ?? null, bcrypt.hashSync(randomBytes(24).toString('hex'), 4)]);
    res.status(201).json({ seller_id: r.rows[0].seller_id });
  } catch (err) { fail(res, err); }
});
router.patch('/sellers/:id', checkSchema({ id: id(), ...Object.fromEntries(Object.entries(sellerFields).map(([k, v]) => [k, { ...v, optional: { options: { values: 'undefined' } } }])) } as any), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE sellers SET company_name = COALESCE($2, company_name), name = COALESCE($3, name), email = COALESCE($4, email), phone_number = COALESCE($5, phone_number), store_url = COALESCE($6, store_url),
              business_description = COALESCE($7, business_description), payout_details = COALESCE($8, payout_details)
       WHERE seller_id = $1 RETURNING seller_id`, [d.id, d.company_name ?? null, d.name ?? null, d.email ?? null, d.phone_number ?? null, d.store_url ?? null, d.business_description ?? null, d.payout_details ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Seller not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.delete('/sellers/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const sid = matchedData(req).id;
  try {
    const used = (await client.query(`SELECT 1 FROM products WHERE seller_id = $1 LIMIT 1`, [sid])).rowCount;
    if (used) return res.status(409).json({ error: 'Products still use this seller. Reassign them first.' });
    const hasHistory = (await client.query(`SELECT 1 FROM orderitems WHERE seller_id = $1 UNION ALL SELECT 1 FROM seller_payouts WHERE seller_id = $1 LIMIT 1`, [sid])).rowCount;
    if (hasHistory) return res.status(409).json({ error: 'This seller has orders or payouts on record, so it cannot be deleted. Suspend it instead.' });
    const r = await client.query(`DELETE FROM sellers WHERE seller_id = $1`, [sid]);
    if (!r.rowCount) return res.status(404).json({ error: 'Seller not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ activity logs
router.get('/audit-log', checkSchema({
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } }, page: pageQ,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { q, page } = matchedData(req);
  const { limit, offset } = pageOf(page);
  const args: unknown[] = [];
  let w = '';
  if (q) { args.push(`%${q}%`); w = `WHERE a.path ILIKE $1 OR u.email ILIKE $1 OR a.body::text ILIKE $1`; }
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM admin_audit_log a LEFT JOIN users u ON u.userid = a.admin_id ${w}`, args)).rows[0].n;
    const rows = (await client.query(
      `SELECT a.auditid, a.createdat, u.email AS admin, a.method, a.path, a.status, a.body
       FROM admin_audit_log a LEFT JOIN users u ON u.userid = a.admin_id ${w} ORDER BY a.auditid DESC LIMIT ${limit} OFFSET ${offset}`, args)).rows;
    // Request bodies can hold passwords-in-transit or personal data; show the keys' values only for non-sensitive ones.
    for (const r of rows) if (r.body && typeof r.body === 'object') for (const k of Object.keys(r.body)) if (/pass|token|secret|otp/i.test(k)) r.body[k] = '[hidden]';
    res.json({ page: page ?? 1, limit, total, entries: rows });
  } catch (err) { fail(res, err); }
});
router.get('/email-log', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['sent', 'failed', 'skipped']] } },
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } }, page: pageQ,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { status, q, page } = matchedData(req);
  const { limit, offset } = pageOf(page);
  const args: unknown[] = [];
  const where: string[] = [];
  if (status) { args.push(status); where.push(`status = $${args.length}`); }
  if (q) { args.push(`%${q}%`); where.push(`(recipient ILIKE $${args.length} OR template ILIKE $${args.length} OR subject ILIKE $${args.length})`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM email_log ${w}`, args)).rows[0].n;
    const rows = (await client.query(`SELECT emailid, recipient, template, subject, status, error, createdat, attempts, next_retry_at, (payload IS NOT NULL) AS can_resend FROM email_log ${w} ORDER BY emailid DESC LIMIT ${limit} OFFSET ${offset}`, args)).rows;
    res.json({ page: page ?? 1, limit, total, emails: rows });
  } catch (err) { fail(res, err); }
});

router.post('/email-log/:id/resend', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const out = await resendEmail(matchedData(req).id);
    if (out === 'unavailable') return res.status(409).json({ error: 'This email cannot be resent (it was sent already, or it is not an order email).' });
    if (out === 'skipped') return res.status(409).json({ error: 'Email is not set up on this server, so nothing was sent.' });
    if (out === 'failed') return res.status(502).json({ error: 'The mail server refused it again. See the error in the log.' });
    res.json({ message: 'Sent' });
  } catch (err) { fail(res, err); }
});

// ================================================================ customer accounts: edit / delete
router.patch('/customers/:id', checkSchema({
  id: id(), username: str(2, 64, true),
  mobile_number: { in: ['body'], optional: { options: { values: 'undefined' } }, isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
  email: { in: ['body'], optional: { options: { values: 'undefined' } }, isEmail: true, isLength: { options: { max: 128 } }, trim: true },
  dob: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (d.username === undefined && d.mobile_number === undefined && d.email === undefined && d.dob === undefined) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const cur = (await client.query(`SELECT email FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Customer not found' });
    const emailChanged = d.email !== undefined && d.email.toLowerCase() !== String(cur.email).toLowerCase();
    if (emailChanged && (await client.query(`SELECT 1 FROM users WHERE lower(email) = lower($1) AND userid <> $2`, [d.email, d.id])).rowCount) return res.status(409).json({ error: 'That email is already in use' });
    if (d.mobile_number !== undefined && (await client.query(`SELECT 1 FROM users WHERE mobile_number = $1 AND userid <> $2`, [d.mobile_number, d.id])).rowCount) return res.status(409).json({ error: 'That phone number is already in use' });
    await client.query(
      `UPDATE users SET username = COALESCE($2, username), mobile_number = COALESCE($3, mobile_number), dob = COALESCE($4, dob),
              email = COALESCE($5, email), email_verified_at = CASE WHEN $6 THEN NULL ELSE email_verified_at END WHERE userid = $1`,
      [d.id, d.username ?? null, d.mobile_number ?? null, d.dob ?? null, emailChanged ? d.email.toLowerCase() : null, emailChanged]);
    // A changed address has to be confirmed again, as when a customer changes it themselves.
    if (emailChanged) void issueEmailVerification(d.id).catch(err => console.error('verification email failed', err));
    res.json({ ok: true });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That email or phone number is already in use' });
    fail(res, err);
  }
});

router.delete('/customers/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const uid = matchedData(req).id;
  if (uid === req.adminId) return res.status(400).json({ error: 'You cannot delete your own account here.' });
  try { await eraseAccount(uid); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

// ================================================================ support messages, gift cards, coupon holders
router.delete('/messages/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`DELETE FROM contact_queries WHERE queryid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Message not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// A gift card that has been spent on an order stays on record; disable it instead.
router.delete('/gift-cards/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const gid = matchedData(req).id;
  try {
    if ((await client.query(`SELECT 1 FROM orders WHERE gift_card_id = $1 LIMIT 1`, [gid])).rowCount) return res.status(409).json({ error: 'This gift card has been used on an order, so it must stay on record. Disable it instead.' });
    const r = await client.query(`DELETE FROM giftcards WHERE cardid = $1`, [gid]);
    if (!r.rowCount) return res.status(404).json({ error: 'Gift card not found' });
    res.json({ ok: true });
  } catch (err: any) {
    if (err.code === '23503') return res.status(409).json({ error: 'This gift card is referenced elsewhere. Disable it instead.' });
    fail(res, err);
  }
});

router.delete('/coupons/:id/assign/:userid', checkSchema({ id: id(), userid: { in: ['params'], isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(`DELETE FROM usercoupons WHERE couponid = $1 AND userid = $2`, [d.id, d.userid]);
    if (!r.rowCount) return res.status(404).json({ error: 'That customer does not have this coupon' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ================================================================ order: tracking correction and internal notes
router.patch('/orders/:id/tracking', checkSchema({
  id: id(), trackingnumber: str(3, 100), carrier: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 30 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const o = (await client.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [d.id])).rows[0];
    if (!o) return res.status(404).json({ error: 'Order not found' });
    if (!['Processing', 'Shipped', 'Delivered'].includes(o.orderstatus)) return res.status(409).json({ error: 'Tracking can be corrected once an order has started shipping.' });
    await client.query(`UPDATE shipping SET trackingnumber = $2, carrier = $3 WHERE orderid = $1`, [d.id, d.trackingnumber, d.carrier ?? null]);
    await client.query(`INSERT INTO order_status_history (orderid, status, note, changed_by, internal) VALUES ($1,$2,$3,$4,true)`, [d.id, o.orderstatus, `Tracking changed to ${d.trackingnumber}${d.carrier ? ` (${d.carrier})` : ''}`, req.adminId]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/orders/:id/notes', checkSchema({ id: id(), note: str(1, 1000) }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO order_status_history (orderid, status, note, changed_by, internal) SELECT orderid, orderstatus, $2, $3, true FROM orders WHERE orderid = $1 RETURNING historyid`, [d.id, d.note, req.adminId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Order not found' });
    res.status(201).json({ historyid: r.rows[0].historyid });
  } catch (err) { fail(res, err); }
});

router.delete('/orders/:id/notes/:hid', checkSchema({ id: id(), hid: { in: ['params'], isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    // Only internal notes can be removed; the status trail itself is a record.
    const r = await client.query(`DELETE FROM order_status_history WHERE historyid = $1 AND orderid = $2 AND internal AND changed_by = $3`, [d.hid, d.id, req.adminId]);
    if (!r.rowCount) return res.status(404).json({ error: 'Note not found (you can only remove your own internal notes)' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
