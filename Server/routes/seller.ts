import express, { Request, Response } from 'express';
import { botGuard } from '../lib/botguard';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { getConfig } from '../lib/config';
import { toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { applyAsSeller, closeSellerAccount, sellerBalance } from '../lib/sellers';
import { cancelSellerItems, deliverSellerItems, shipSellerItems } from '../lib/fulfilment';
import { updateReturn } from '../lib/orders';
import { refreshConnectStatus, startOnboarding } from '../lib/connect';
import { requireActiveSeller, requireSellerProfile } from '../middleware/sellerAuth';
import { REFUND_SHARE } from '../lib/sql';
import { sendCsv } from '../lib/csv';
import { documentHandlers, IMAGE_REF_MESSAGE, UPLOAD_REF, isImageRef, uploadHandlers } from '../lib/uploads';
import { productEditing } from './productEditing';
import { assertAccess, listConversations, readConversation, reply, setClosed } from '../lib/conversations';
import { requireCapability } from '../lib/capabilities';
import { requireSellerOwner, requireSellerPermission, requireSellerSubscription } from '../lib/sellerPermissions';
import { applySubscription } from '../lib/subscriptions';
import { PHONE_RE } from '../validators/addressRules';

/**
 * The seller dashboard API. Mounted behind requireUser: the caller is a signed-in customer who has (or is
 * applying for) a seller profile. Everything is scoped to that profile's own products and order items.
 */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };
const optStr = (max: number) => ({ in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max } } });
const idParam = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const pageQ = { in: ['query' as const], optional: true as const, isInt: { options: { min: 1, max: 1_000_000 } }, toInt: true as const };

const profileFields = {
  company_name: { in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min: 2, max: 255 } }, errorMessage: 'Enter your business name (2-255 characters)' },
  business_description: optStr(2000),
  phone_number: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number' },
  store_url: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isURL: { options: { protocols: ['http', 'https'], require_protocol: true } }, isLength: { options: { max: 255 } }, errorMessage: 'Website must be a full http(s) link' },
  payout_details: optStr(1000),
};

/** Public storefront details. Sent as '' to clear a field; only fields present in the request are touched. */
const imageField = { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === '' || isImageRef(v) }, errorMessage: IMAGE_REF_MESSAGE };
const storefrontFields = {
  tagline: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 160 } }, errorMessage: 'The tagline can be up to 160 characters' },
  shipping_policy: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 2000 } }, errorMessage: 'Shipping information can be up to 2000 characters' },
  return_policy: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 2000 } }, errorMessage: 'Return information can be up to 2000 characters' },
  profile_image_url: imageField,
  banner_url: imageField,
  // Own shipping fee. Empty (or null) goes back to the store's standard rate.
  shipping_rate: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === '' || v === null || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1000) }, errorMessage: 'Shipping fee must be between 0 and 1000, or empty' },
  free_shipping_over: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === '' || v === null || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100000) }, errorMessage: 'Free shipping amount must be between 0 and 100000, or empty' },
};

router.post('/apply', botGuard, checkSchema({
  ...profileFields,
  accept_terms: { in: ['body' as const], custom: { options: (v: unknown) => v === true }, errorMessage: 'Please accept the seller terms to apply' },
  answers: { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === null || (typeof v === 'object' && !Array.isArray(v)) }, errorMessage: 'Onboarding answers must be an object' },
  planid: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isInt: { options: { min: 1 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  const answers = (req.body?.answers && typeof req.body.answers === 'object' && !Array.isArray(req.body.answers)
    ? req.body.answers : {}) as Record<string, unknown>;
  try {
    const cfg = getConfig();
    if (!cfg.vendorRegistrationOpen) return res.status(403).json({ error: 'Seller applications are currently closed.' });
    let chosenPlan: { planid: number; monthly_fee: number; trial_days: number } | null = null;
    if (cfg.vendorRequirePlan) {
      const planid = Number(req.body?.planid);
      chosenPlan = planid ? (await client.query(`SELECT planid, monthly_fee, trial_days FROM vendor_plans WHERE planid = $1 AND active`, [planid])).rows[0] ?? null : null;
      if (!chosenPlan) return res.status(400).json({ error: 'Choose a vendor plan to apply', fields: ['planid'] });
    }
    // Required custom onboarding questions must be answered before the application is created.
    const steps = (await client.query(`SELECT fields, required FROM onboarding_steps WHERE active ORDER BY sort_order, stepid`)).rows;
    const missing: string[] = [];
    for (const step of steps) {
      if (step.required === false) continue;
      for (const f of (step.fields as { key: string; type?: string; required?: boolean }[]) ?? []) {
        if (f.required === false) continue;
        const v = answers[f.key];
        const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (f.type === 'checkbox' && !v);
        if (empty) missing.push(f.key);
      }
    }
    if (missing.length) return res.status(400).json({ error: 'Please answer the required onboarding questions', fields: missing });
    // Answers are short values; a file answer must be one of our own uploads, never a pasted URL.
    for (const [key, value] of Object.entries(answers)) {
      if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'string' && value.length > 2000)) {
        return res.status(400).json({ error: 'One of the answers is not valid', fields: [key] });
      }
      const fileField = steps.some(step => ((step.fields as { key: string; type?: string }[]) ?? []).some(f => f.key === key && f.type === 'file'));
      if (fileField && value !== '' && value !== false && !(typeof value === 'string' && UPLOAD_REF.test(value))) {
        return res.status(400).json({ error: 'Upload that file through the form.', fields: [key] });
      }
    }
    const seller_id = await applyAsSeller(req.userId as number, d as never);
    if (chosenPlan) {
      const start = new Date();
      const trial = Number(chosenPlan.trial_days) > 0;
      const end = new Date(start.getTime() + (trial ? Number(chosenPlan.trial_days) : 30) * 86_400_000).toISOString().slice(0, 10);
      await applySubscription({
        sellerId: seller_id, planid: chosenPlan.planid, status: trial ? 'trial' : 'active',
        trialEnds: trial ? end : null, currentPeriodEnd: end,
      });
    }
    if (Object.keys(answers).length) {
      await client.query(
        `INSERT INTO seller_application_answers (seller_id, answers) VALUES ($1,$2::jsonb)
         ON CONFLICT (seller_id) DO UPDATE SET answers = EXCLUDED.answers, updatedat = now()`, [seller_id, JSON.stringify(answers)]);
    }
    res.status(201).json({ seller_id });
  } catch (err) { fail(res, err); }
});

// A signed-in applicant can attach an image or a PDF to an onboarding question, before the seller profile exists.
router.post('/apply/upload', ...uploadHandlers);
router.post('/apply/upload-document', ...documentHandlers);

router.use(requireSellerProfile);

router.get('/me', async (req: Request, res: Response) => {
  try {
    const s = (await client.query(
      `SELECT seller_id, company_name, name, email, phone_number, store_url, business_description, payout_details, tagline, shipping_policy, return_policy, profile_image_url, banner_url, shipping_rate, free_shipping_over, status, applied_at, decided_at, decision_note,
              COALESCE(commission_percent, $2) AS commission_percent, (commission_percent IS NOT NULL) AS custom_commission,
              (SELECT status FROM seller_subscriptions x WHERE x.seller_id = sellers.seller_id) AS subscription_status
       FROM sellers WHERE seller_id = $1`, [req.sellerId, getConfig().commissionPercent])).rows[0];
    res.json({
      seller: { ...s, is_staff: !!req.sellerIsStaff, permissions: req.sellerPermissions ?? null },
      // Staff see the work, not the shop's money.
      balance: !req.sellerIsStaff && (req.sellerStatus === 'approved' || req.sellerStatus === 'suspended') ? await sellerBalance(req.sellerId as number) : null,
    });
  } catch (err) { fail(res, err); }
});

router.patch('/me', requireCapability('storefront'), requireSellerSubscription, requireSellerPermission('profile'), checkSchema({ ...Object.fromEntries(Object.entries(profileFields).map(([k, v]) => [k, { ...v, optional: (v as { optional?: unknown }).optional ?? { options: { values: 'undefined' } } }])), ...storefrontFields } as never), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const body = req.body as Record<string, unknown>;
    const sets: string[] = ['company_name = $2'];
    const args: unknown[] = [req.sellerId, d.company_name];
    for (const k of ['business_description', 'phone_number', 'store_url', 'payout_details'] as const) {
      if (body[k] === undefined) continue;
      const v = d[k];
      args.push(v === '' || v === undefined || v === null ? null : v);
      sets.push(`${k} = $${args.length}`);
    }
    await client.query(`UPDATE sellers SET ${sets.join(', ')} WHERE seller_id = $1`, args);
    for (const k of Object.keys(storefrontFields)) {
      if (req.body[k] !== undefined) await client.query(`UPDATE sellers SET ${k} = $2 WHERE seller_id = $1`, [req.sellerId, d[k] === '' ? null : d[k]]);
    }
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.use(requireActiveSeller);
/** Applies a guard to writes but leaves reads available (a past-due shop can still see and ship its orders). */
const whenWriting = (mw: (req: Request, res: Response, next: express.NextFunction) => void) =>
  (req: Request, res: Response, next: express.NextFunction) => (req.method === 'GET' || req.method === 'HEAD' ? next() : mw(req, res, next));
// Staff only reach the sections the shop owner allowed.
router.use('/orders', requireCapability('orders'), requireSellerPermission('orders'));
router.use('/returns', requireCapability('orders'), requireSellerPermission('returns'));
router.use('/earnings', requireCapability('payouts'), requireSellerPermission('earnings'));
router.use('/payouts', requireCapability('payouts'), requireSellerPermission('earnings'));
router.use('/stripe', requireCapability('payouts'));

// Conversations with customers. Suspended and closed sellers can still read; only an approved seller can answer.
const approvedOnly = (req: Request, res: Response, next: express.NextFunction) => (req.sellerStatus === 'approved' ? next() : res.status(403).json({ error: 'Your seller account is not active.' }));
const mine = (req: Request) => ({ kind: 'seller' as const, sellerId: req.sellerId as number });
router.use('/conversations', requireSellerPermission('messages'), requireCapability('inbox'));
router.get('/conversations', checkSchema({ page: pageQ }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try { res.json(await listConversations(mine(req), { page: matchedData(req).page })); } catch (err) { fail(res, err); }
});
router.get('/conversations/:id', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try { res.json(await readConversation(matchedData(req).id, mine(req))); } catch (err) { fail(res, err); }
});
router.post('/conversations/:id/reply', approvedOnly, whenWriting(requireSellerSubscription), checkSchema({ id: idParam, body: { in: ['body'], optional: { options: { values: 'null' } }, isString: true, trim: true, isLength: { options: { max: 2000 } }, errorMessage: 'Messages can be up to 2000 characters' }, image: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await assertAccess(d.id, mine(req)); await reply(d.id, 'seller', d.body ?? '', d.image); res.status(201).json({ ok: true }); } catch (err) { fail(res, err); }
});
router.post('/conversations/:id/close', approvedOnly, whenWriting(requireSellerSubscription), checkSchema({ id: idParam, closed: { in: ['body'], optional: true, isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await assertAccess(d.id, mine(req)); await setClosed(d.id, d.closed ?? true); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

// Product photos. Only an active seller may upload.
router.post('/uploads/image', requireSellerPermission('products'), (req: Request, res: Response, next) => (req.sellerStatus === 'approved' ? next() : res.status(403).json({ error: 'Your seller account is not active.' })), ...uploadHandlers);

// ------------------------------------------------------- automatic payouts (Stripe)
router.post('/stripe/onboard', requireSellerOwner, async (req: Request, res: Response) => {
  if (req.sellerStatus !== 'approved') return res.status(403).json({ error: 'Your seller account is not active.' });
  try { res.json({ url: await startOnboarding(req.sellerId as number) }); } catch (err) { fail(res, err); }
});
router.get('/stripe/status', async (req: Request, res: Response) => {
  try { res.json(await refreshConnectStatus(req.sellerId as number)); } catch (err) { fail(res, err); }
});

// Leaving: listings come off sale, history and earnings stay. Only possible with no orders left to fulfil.
router.post('/close', requireSellerOwner, async (req: Request, res: Response) => {
  try { await closeSellerAccount(req.sellerId as number); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ dashboard
router.get('/stats', async (req: Request, res: Response) => {
  const sid = req.sellerId;
  try {
    const [month, toShip, returns, top, low, balance] = await Promise.all([
      client.query(
        `SELECT COUNT(DISTINCT oi.orderid)::int AS orders, COALESCE(SUM(oi.quantity), 0)::int AS units,
                COALESCE(SUM(oi.unit_price * oi.quantity), 0) AS gross, COALESCE(SUM(oi.seller_earning), 0) AS earned
         FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid
         WHERE oi.seller_id = $1 AND o.createdat > now() - interval '30 days' AND o.orderstatus NOT IN ('Cancelled','Failed','Refunded') AND oi.fulfilment_status <> 'Cancelled'`, [sid]),
      client.query(
        `SELECT COUNT(DISTINCT oi.orderid)::int AS n FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid JOIN payments p ON p.orderid = o.orderid
         WHERE oi.seller_id = $1 AND oi.fulfilment_status = 'Pending' AND o.orderstatus IN ('Confirmed','Processing') AND (p.paymentmethod <> 'Card' OR p.paymentstatus IN ('Confirmed','Partially Refunded'))`, [sid]),
      client.query(
        `SELECT COUNT(*)::int AS n FROM return_requests r WHERE r.status IN ('Requested','Approved','Received')
         AND EXISTS (SELECT 1 FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id = $1)`, [sid]),
      client.query(
        `SELECT p.productid, p.title, SUM(oi.quantity)::int AS units, SUM(oi.seller_earning) AS earned
         FROM orderitems oi JOIN products p ON p.productid = oi.productid JOIN orders o ON o.orderid = oi.orderid
         WHERE oi.seller_id = $1 AND o.orderstatus NOT IN ('Cancelled','Failed','Refunded') AND oi.fulfilment_status <> 'Cancelled' GROUP BY p.productid ORDER BY units DESC LIMIT 5`, [sid]),
      client.query(`SELECT productid, title, stock FROM products WHERE seller_id = $1 AND archived_at IS NULL AND stock <= $2 ORDER BY stock, productid LIMIT 10`, [sid, getConfig().lowStockThreshold]),
      sellerBalance(sid as number),
    ]);
    // Staff without the earnings permission see the work, but no money.
    const hideMoney = !!req.sellerIsStaff && (req.sellerPermissions ?? {}).earnings !== true;
    const last30 = hideMoney ? { ...month.rows[0], gross: 0, earned: 0 } : month.rows[0];
    const topProducts = hideMoney ? top.rows.map(r => ({ ...r, earned: 0 })) : top.rows;
    res.json({
      last30, toShip: toShip.rows[0].n, openReturns: returns.rows[0].n, topProducts, lowStock: low.rows,
      balance: hideMoney ? { pending: 0, available: 0, paidOut: 0, lifetime: 0 } : balance,
    });
  } catch (err) { fail(res, err); }
});

router.get('/categories', async (_req, res) => {
  try {
    res.json({ categories: (await client.query(`SELECT categoryid, name, maincategory FROM categories ORDER BY maincategory, name`)).rows });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------- products
router.get('/products', requireCapability('catalog'), requireSellerPermission('products'), checkSchema({
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  archived: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
  lowStock: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
  page: pageQ,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { q, archived, lowStock, page = 1 } = matchedData(req);
  const args: unknown[] = [req.sellerId];
  let where = `WHERE p.seller_id = $1 AND p.archived_at IS ${archived ? 'NOT NULL' : 'NULL'}`;
  if (q) { args.push(`%${q}%`); where += ` AND p.title ILIKE $${args.length}`; }
  if (lowStock) { args.push(getConfig().lowStockThreshold); where += ` AND p.stock <= $${args.length}`; }
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM products p ${where}`, args)).rows[0].n;
    const rows = (await client.query(
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, p.archived_at, p.archive_reason, COALESCE(pp.sold, 0) AS sold, COALESCE(pp.stars, 0) AS stars,
              (SELECT imglink FROM productimages i WHERE i.productid = p.productid AND i.isprimary LIMIT 1) AS imglink
       FROM products p LEFT JOIN productparams pp ON pp.productid = p.productid ${where} ORDER BY p.productid DESC LIMIT 20 OFFSET ${(page - 1) * 20}`, args)).rows;
    res.json({ page, limit: 20, total, products: rows });
  } catch (err) { fail(res, err); }
});

// create / edit / stock / archive / images / colours / sizes: the same code the admin panel uses, limited to this seller's products.
const editing = productEditing(true);
const productPath = (path: string) => /^\/(products|images|colors|sizes)(\/|$)/.test(path);
router.use((req, res, next) => (productPath(req.path) ? requireCapability('catalog')(req, res, next) : next()));
router.use((req, res, next) => (productPath(req.path) ? requireSellerPermission('products')(req, res, next) : next()));
router.use((req, res, next) => (productPath(req.path) ? whenWriting(requireSellerSubscription)(req, res, next) : next()));
router.use((req, res, next) => (productPath(req.path) ? editing(req, res, next) : next()));

// --------------------------------------------------------------------- orders
const SUMMARY = `CASE WHEN bool_and(oi.fulfilment_status = 'Cancelled') THEN 'Cancelled'
                      WHEN bool_and(oi.fulfilment_status IN ('Delivered','Cancelled')) THEN 'Delivered'
                      WHEN bool_and(oi.fulfilment_status IN ('Shipped','Delivered','Cancelled')) THEN 'Shipped'
                      ELSE 'To ship' END`;
router.get('/orders', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['To ship', 'Shipped', 'Delivered', 'Cancelled']] } }, page: pageQ,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { status, page = 1 } = matchedData(req);
  const args: unknown[] = [req.sellerId];
  let having = '';
  if (status) { args.push(status); having = `HAVING ${SUMMARY} = $2`; }
  try {
    const base = `FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid JOIN payments p ON p.orderid = o.orderid WHERE oi.seller_id = $1 GROUP BY o.orderid, p.paymentmethod, p.paymentstatus ${having}`;
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM (SELECT o.orderid ${base}) t`, args)).rows[0].n;
    const rows = (await client.query(
      `SELECT o.orderid, o.createdat, o.orderstatus, p.paymentmethod, p.paymentstatus, SUM(oi.quantity)::int AS units,
              SUM(oi.unit_price * oi.quantity) AS gross, SUM(oi.seller_earning) AS earning, ${SUMMARY} AS fulfilment
       ${base} ORDER BY o.createdat DESC, o.orderid DESC LIMIT 20 OFFSET ${(page - 1) * 20}`, args)).rows;
    res.json({ page, limit: 20, total, orders: rows });
  } catch (err) { fail(res, err); }
});

router.get('/orders/:id', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const oid = matchedData(req).id;
  try {
    const o = (await client.query(
      `SELECT o.orderid, o.createdat, o.orderstatus, p.paymentmethod, p.paymentstatus,
              a.username AS ship_name, a.contactnumber AS ship_phone, a.addressline1, a.addressline2, a.city, a.state, a.country, a.postalcode
       FROM orders o JOIN payments p ON p.orderid = o.orderid
       LEFT JOIN shipping s ON s.orderid = o.orderid LEFT JOIN addresses a ON a.addressid = s.addressid
       WHERE o.orderid = $1 AND EXISTS (SELECT 1 FROM orderitems WHERE orderid = o.orderid AND seller_id = $2)`, [oid, req.sellerId])).rows[0];
    if (!o) return res.status(404).json({ error: 'Order not found' });
    const items = (await client.query(
      `SELECT oi.orderitemid, p.productid, p.title, oi.quantity, oi.unit_price, oi.seller_earning, oi.commission_percent, oi.fulfilment_status, oi.tracking_number, oi.carrier, oi.shipped_at, oi.delivered_at,
              c.colorname, sz.sizename
       FROM orderitems oi JOIN products p ON p.productid = oi.productid
       LEFT JOIN productcolors c ON c.colorid = oi.colorid LEFT JOIN productsizes sz ON sz.sizeid = oi.sizeid
       WHERE oi.orderid = $1 AND oi.seller_id = $2 ORDER BY oi.orderitemid`, [oid, req.sellerId])).rows;
    const ret = (await client.query(`SELECT returnid, reason, status, admin_note, createdat FROM return_requests WHERE orderid = $1 ORDER BY returnid DESC LIMIT 1`, [oid])).rows[0] ?? null;
    const canShip = ['Confirmed', 'Processing'].includes(o.orderstatus) && (o.paymentmethod !== 'Card' || ['Confirmed', 'Partially Refunded'].includes(o.paymentstatus)) && items.some(i => i.fulfilment_status === 'Pending');
    const canDeliver = ['Processing', 'Shipped'].includes(o.orderstatus) && items.some(i => i.fulfilment_status === 'Shipped');
    res.json({ order: o, items, return: ret, canShip, canDeliver });
  } catch (err) { fail(res, err); }
});

router.post('/orders/:id/ship', checkSchema({
  id: idParam,
  trackingnumber: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 3, max: 100 } }, errorMessage: 'Enter the tracking number (3-100 characters)' },
  carrier: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 30 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  if (req.sellerStatus !== 'approved' && req.sellerStatus !== 'suspended') return res.status(403).json({ error: 'Not allowed' });
  const d = matchedData(req);
  try {
    await shipSellerItems(req.sellerId as number, d.id, { trackingnumber: d.trackingnumber, carrier: d.carrier });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// A typo in a tracking number is fixable until the parcel has been delivered.
router.patch('/orders/:id/tracking', checkSchema({
  id: idParam,
  trackingnumber: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 3, max: 100 } }, errorMessage: 'Enter the tracking number (3-100 characters)' },
  carrier: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 30 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  if (req.sellerStatus !== 'approved' && req.sellerStatus !== 'suspended') return res.status(403).json({ error: 'Not allowed' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE orderitems SET tracking_number = $3, carrier = $4 WHERE orderid = $1 AND seller_id = $2 AND fulfilment_status = 'Shipped'`, [d.id, req.sellerId, d.trackingnumber, d.carrier ?? null]);
    if (!r.rowCount) {
      const has = (await client.query(`SELECT 1 FROM orderitems WHERE orderid = $1 AND seller_id = $2`, [d.id, req.sellerId])).rowCount;
      return has ? res.status(409).json({ error: 'There is no shipped parcel of yours in this order to correct.' }) : res.status(404).json({ error: 'Order not found' });
    }
    // The order's own tracking shows the most recent parcel when there is only one seller in it.
    await client.query(
      `UPDATE shipping SET trackingnumber = $2, carrier = $3 WHERE orderid = $1 AND NOT EXISTS (SELECT 1 FROM orderitems WHERE orderid = $1 AND seller_id IS DISTINCT FROM $4)`,
      [d.id, d.trackingnumber, d.carrier ?? null, req.sellerId]);
    await client.query(`INSERT INTO order_status_history (orderid, status, note, internal) SELECT orderid, orderstatus, $2, true FROM orders WHERE orderid = $1`, [d.id, `Seller corrected tracking to ${d.trackingnumber}`]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/orders/:id/deliver', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  if (req.sellerStatus !== 'approved' && req.sellerStatus !== 'suspended') return res.status(403).json({ error: 'Not allowed' });
  try {
    await deliverSellerItems(req.sellerId as number, matchedData(req).id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/orders/:id/cancel-items', checkSchema({
  id: idParam,
  reason: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 3, max: 200 } }, errorMessage: 'Tell the customer why (3-200 characters)' },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  if (req.sellerStatus !== 'approved' && req.sellerStatus !== 'suspended') return res.status(403).json({ error: 'Not allowed' });
  const d = matchedData(req);
  try {
    const r = await cancelSellerItems(req.sellerId as number, d.id, d.reason);
    res.json({ ok: true, ...r });
  } catch (err) { fail(res, err); }
});

// -------------------------------------------------------------------- returns
router.get('/returns', checkSchema({ page: pageQ }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { page = 1 } = matchedData(req);
  try {
    const rows = (await client.query(
      `SELECT r.returnid, r.orderid, r.reason, r.status, r.admin_note, r.createdat,
              NOT EXISTS (SELECT 1 FROM orderitems o2 WHERE o2.orderid = r.orderid AND o2.seller_id IS DISTINCT FROM $1) AS sole_seller,
              (SELECT json_build_object('decision', n.decision, 'note', n.note) FROM return_seller_notes n WHERE n.returnid = r.returnid AND n.seller_id = $1) AS my_note,
              (SELECT string_agg(p.title || ' × ' || oi.quantity, ', ') FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = r.orderid AND oi.seller_id = $1) AS my_items
       FROM return_requests r WHERE EXISTS (SELECT 1 FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id = $1)
       ORDER BY r.createdat DESC LIMIT 20 OFFSET ${(page - 1) * 20}`, [req.sellerId])).rows;
    const total = Number((await client.query(
      `SELECT COUNT(*)::int AS n FROM return_requests r WHERE EXISTS (SELECT 1 FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id = $1)`, [req.sellerId])).rows[0].n);
    res.json({ page, limit: 20, total, returns: rows });
  } catch (err) { fail(res, err); }
});

// A seller can move a return along only when every item in the order is theirs; refunding money stays with the store.
router.patch('/returns/:id', whenWriting(requireSellerSubscription), checkSchema({
  id: idParam, status: { in: ['body'], isIn: { options: [['Approved', 'Rejected', 'Received']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if (req.sellerStatus !== 'approved') return res.status(403).json({ error: 'Your seller account is not active.' });
    const r = (await client.query(
      `SELECT r.orderid, NOT EXISTS (SELECT 1 FROM orderitems o2 WHERE o2.orderid = r.orderid AND o2.seller_id IS DISTINCT FROM $2) AS sole
       FROM return_requests r WHERE r.returnid = $1 AND EXISTS (SELECT 1 FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id = $2)`, [d.id, req.sellerId])).rows[0];
    if (!r) return res.status(404).json({ error: 'Return not found' });
    if (!r.sole) return res.status(403).json({ error: 'This order includes items from other sellers, so the store handles the return.' });
    await updateReturn(d.id, d.status, { note: d.note });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// On an order shared with other sellers the store decides, but each seller can say whether they agree and why.
router.put('/returns/:id/note', whenWriting(requireSellerSubscription), checkSchema({
  id: idParam, decision: { in: ['body'], isIn: { options: [['Agree', 'Disagree']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const mine = (await client.query(
      `SELECT 1 FROM return_requests r WHERE r.returnid = $1 AND r.status IN ('Requested','Approved','Received') AND EXISTS (SELECT 1 FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id = $2)`, [d.id, req.sellerId])).rowCount;
    if (!mine) return res.status(404).json({ error: 'Return not found' });
    await client.query(
      `INSERT INTO return_seller_notes (returnid, seller_id, decision, note) VALUES ($1,$2,$3,$4)
       ON CONFLICT (returnid, seller_id) DO UPDATE SET decision = EXCLUDED.decision, note = EXCLUDED.note, createdat = now()`, [d.id, req.sellerId, d.decision, d.note ?? null]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------ money and reviews
router.get('/earnings', checkSchema({ page: pageQ }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { page = 1 } = matchedData(req);
  try {
    const lines = (await client.query(
      `SELECT oi.orderitemid, oi.orderid, p.title, oi.quantity, oi.unit_price, oi.commission_percent, oi.seller_earning, oi.fulfilment_status, oi.delivered_at, o.orderstatus,
              oi.seller_earning * (1 - ${REFUND_SHARE.replace(/\bp\./g, 'pay.')}) AS earning_after_refunds,
              CASE WHEN oi.delivered_at IS NOT NULL THEN oi.delivered_at + make_interval(days => CASE WHEN p.final_sale THEN 0 ELSE COALESCE(p.return_window_days, $2) END) END AS available_on
       FROM orderitems oi JOIN products p ON p.productid = oi.productid JOIN orders o ON o.orderid = oi.orderid JOIN payments pay ON pay.orderid = o.orderid
       WHERE oi.seller_id = $1 AND oi.seller_earning > 0 ORDER BY oi.orderitemid DESC LIMIT 25 OFFSET ${(page - 1) * 25}`, [req.sellerId, getConfig().returnWindowDays])).rows;
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM orderitems WHERE seller_id = $1 AND seller_earning > 0`, [req.sellerId])).rows[0].n;
    res.json({ page, limit: 25, total, balance: await sellerBalance(req.sellerId as number), returnWindowDays: getConfig().returnWindowDays, lines });
  } catch (err) { fail(res, err); }
});

// Coupons a seller offers on their own products. Public (anyone with the code), percentage only, and paid for by the seller.
const dateField = { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isISO8601: true as const, toDate: true as const };
router.use('/coupons', requireSellerPermission('coupons'), requireCapability('discounts'), whenWriting(requireSellerSubscription));
router.get('/coupons', async (req: Request, res: Response) => {
  try { res.json({ coupons: (await client.query(`SELECT couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, active, usage_limit, used_count, createdat FROM coupons WHERE seller_id = $1 ORDER BY couponid DESC`, [req.sellerId])).rows }); } catch (err) { fail(res, err); }
});
router.post('/coupons', approvedOnly, checkSchema({
  code: { in: ['body'], isString: true, trim: true, customSanitizer: { options: (v: string) => String(v ?? '').toUpperCase() }, matches: { options: /^[A-Z0-9_-]{3,30}$/ }, errorMessage: 'The code is 3 to 30 letters, numbers, - or _' },
  description: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 200 } } },
  discountpercentage: { in: ['body'], isFloat: { options: { min: 1, max: 90 } }, toFloat: true, errorMessage: 'The discount is between 1% and 90%' },
  maxdiscountamount: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0.01, max: 100000 } }, toFloat: true },
  minpurchaseamount: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 100000 } }, toFloat: true },
  validfrom: dateField, validuntil: dateField,
  usage_limit: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 1, max: 1_000_000 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (d.validfrom && d.validuntil && d.validfrom > d.validuntil) return res.status(400).json({ error: 'The end date is before the start date.' });
  try {
    const r = await client.query(
      `INSERT INTO coupons (code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, usage_limit, is_public, free_shipping, seller_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,false,$9) RETURNING couponid, code`,
      [d.code, d.description ?? null, d.discountpercentage, d.maxdiscountamount ?? null, d.minpurchaseamount ?? null, d.validfrom ?? null, d.validuntil ?? null, d.usage_limit ?? null, req.sellerId]);
    res.status(201).json({ coupon: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That code is already taken. Choose another.' });
    fail(res, err);
  }
});
router.patch('/coupons/:id', approvedOnly, checkSchema({ id: idParam, active: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE coupons SET active = $3 WHERE couponid = $1 AND seller_id = $2 RETURNING couponid`, [d.id, req.sellerId, d.active]);
    if (!r.rowCount) return res.status(404).json({ error: 'Coupon not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.delete('/coupons/:id', approvedOnly, checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const c = (await client.query(`SELECT used_count FROM coupons WHERE couponid = $1 AND seller_id = $2`, [d.id, req.sellerId])).rows[0];
    if (!c) return res.status(404).json({ error: 'Coupon not found' });
    if (c.used_count > 0) return res.status(409).json({ error: 'This coupon has been used on orders, so it can’t be deleted. Switch it off instead.' });
    await client.query(`DELETE FROM coupons WHERE couponid = $1`, [d.id]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

/** Sales over a date range (default: the last 30 days). Cancelled items and orders are left out. */
const rangeQuery = { from: { in: ['query' as const], optional: true as const, isISO8601: { options: { strict: true } }, errorMessage: 'from must be a date like 2026-01-31' }, to: { in: ['query' as const], optional: true as const, isISO8601: { options: { strict: true } }, errorMessage: 'to must be a date like 2026-01-31' } };
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const range = (q: { from?: string; to?: string }) => {
  const to = q.to ? new Date(`${q.to.slice(0, 10)}T00:00:00Z`) : new Date(`${dayOf(new Date())}T00:00:00Z`);
  const from = q.from ? new Date(`${q.from.slice(0, 10)}T00:00:00Z`) : new Date(to.getTime() - 29 * 86_400_000);
  if (from > to) return { error: 'The start date is after the end date.' } as const;
  if ((to.getTime() - from.getTime()) / 86_400_000 > 365) return { error: 'Choose a range of up to a year.' } as const;
  return { from: dayOf(from), to: dayOf(to) } as const;
};
const SALES = `FROM orderitems oi JOIN products p ON p.productid = oi.productid JOIN orders o ON o.orderid = oi.orderid
  WHERE oi.seller_id = $1 AND oi.fulfilment_status <> 'Cancelled' AND o.orderstatus NOT IN ('Cancelled', 'Failed', 'Pending', 'Refunded')
    AND o.createdat >= $2::date AND o.createdat < $3::date + 1`;
router.use('/report', requireSellerPermission('reports'), requireCapability('analytics'));
router.get('/report', checkSchema(rangeQuery), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const r = range(matchedData(req));
  if ('error' in r) return res.status(400).json({ error: r.error });
  try {
    const args = [req.sellerId, r.from, r.to];
    const [totals, byDay, byProduct] = await Promise.all([
      client.query(`SELECT COUNT(DISTINCT oi.orderid)::int AS orders, COALESCE(SUM(oi.quantity), 0)::int AS units, COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS gross, COALESCE(SUM(oi.seller_earning), 0) AS earned ${SALES}`, args),
      client.query(`SELECT o.createdat::date AS day, COUNT(DISTINCT oi.orderid)::int AS orders, SUM(oi.quantity)::int AS units, SUM(oi.quantity * oi.unit_price) AS gross, SUM(oi.seller_earning) AS earned ${SALES} GROUP BY 1 ORDER BY 1`, args),
      client.query(`SELECT p.productid, p.title, SUM(oi.quantity)::int AS units, SUM(oi.quantity * oi.unit_price) AS gross, SUM(oi.seller_earning) AS earned ${SALES} GROUP BY p.productid, p.title ORDER BY gross DESC LIMIT 20`, args),
    ]);
    res.json({ from: r.from, to: r.to, totals: totals.rows[0], byDay: byDay.rows, byProduct: byProduct.rows });
  } catch (err) { fail(res, err); }
});
router.get('/report.csv', checkSchema(rangeQuery), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const r = range(matchedData(req));
  if ('error' in r) return res.status(400).json({ error: r.error });
  try {
    const rows = (await client.query(
      `SELECT o.createdat, oi.orderid, p.title, oi.quantity, oi.unit_price, oi.quantity * oi.unit_price AS gross, oi.commission_percent, oi.seller_earning, oi.fulfilment_status ${SALES} ORDER BY oi.orderitemid`, [req.sellerId, r.from, r.to])).rows;
    sendCsv(res, `sales-${r.from}-to-${r.to}`, ['placed_at', 'order', 'product', 'quantity', 'unit_price', 'gross', 'commission_percent', 'your_earning', 'fulfilment'],
      rows.map(x => [x.createdat, x.orderid, x.title, x.quantity, x.unit_price, x.gross, x.commission_percent, x.seller_earning, x.fulfilment_status]));
  } catch (err) { fail(res, err); }
});

router.get('/payouts', async (req: Request, res: Response) => {
  try {
    res.json({ payouts: (await client.query(`SELECT payoutid, amount, method, reference, note, createdat FROM seller_payouts WHERE seller_id = $1 ORDER BY payoutid DESC LIMIT 200`, [req.sellerId])).rows });
  } catch (err) { fail(res, err); }
});

router.get('/reviews', checkSchema({ page: pageQ }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const { page = 1 } = matchedData(req);
  try {
    const reviews = (await client.query(
      `SELECT r.reviewid, p.productid, p.title AS product, r.rating, r.title, r.comment, u.username, r.createdat
       FROM reviews r JOIN products p ON p.productid = r.productid JOIN users u ON u.userid = r.userid
       WHERE p.seller_id = $1 ORDER BY r.createdat DESC LIMIT 20 OFFSET ${(page - 1) * 20}`, [req.sellerId])).rows;
    const total = Number((await client.query(
      `SELECT COUNT(*)::int AS n FROM reviews r JOIN products p ON p.productid = r.productid WHERE p.seller_id = $1`, [req.sellerId])).rows[0].n);
    res.json({ page, limit: 20, total, reviews });
  } catch (err) { fail(res, err); }
});

export default router;
