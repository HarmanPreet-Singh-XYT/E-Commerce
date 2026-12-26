import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { CAPABILITIES, capabilityEnabled, isCapabilityAvailable } from '../lib/capabilities';
import { assertPlanCapacity, planForSeller, sellerProductCount } from '../lib/plans';
import { SELLER_SECTIONS, requireSellerOwner, requireSellerSubscription } from '../lib/sellerPermissions';
import { applySubscription, cancelPlan, startBillingPortal, startPlanCheckout } from '../lib/subscriptions';
import { requireSellerProfile } from '../middleware/sellerAuth';
import { requireCapability } from '../lib/capabilities';
import { accountMail } from '../lib/mailer';
import { sellerBalance } from '../lib/sellers';
import { aiConfigured, aiModel, generateAi } from '../lib/ai';
import { siteUrl } from '../lib/store';

/** Plan, capabilities, access requests and the seller's own staff. Mounted at /seller. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { res.status(400).json({ error: 'Validation error', fields: v.array().map(e => (e as any).path) }); return false; } return true; };
const idParam = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };
const permissions = {
  in: ['body' as const], optional: true as const,
  custom: {
    options: (v: unknown) => v === null || (typeof v === 'object' && !Array.isArray(v) && Object.entries(v as Record<string, unknown>).every(([k, x]) => (SELLER_SECTIONS as readonly string[]).includes(k) && typeof x === 'boolean')),
    errorMessage: `Permissions are booleans for: ${SELLER_SECTIONS.join(', ')}`,
  },
};

router.use(requireSellerProfile);

const staffCount = async (sellerId: number) => Number((await client.query(`SELECT COUNT(*)::int AS n FROM seller_staff WHERE seller_id = $1 AND active`, [sellerId])).rows[0].n);

router.get('/plan', async (req: Request, res: Response) => {
  try {
    const plan = await planForSeller(req.sellerId as number);
    const [plans, products, staff] = await Promise.all([
      client.query(`SELECT planid, name, monthly_fee, commission_percent, product_limit, staff_limit, trial_days FROM vendor_plans WHERE active ORDER BY monthly_fee`),
      sellerProductCount(req.sellerId as number),
      staffCount(req.sellerId as number),
    ]);
    res.json({ plan, plans: plans.rows, usage: { products, staff } });
  } catch (err) { fail(res, err); }
});

// A free plan or a first-time trial is applied directly; a paid plan opens Stripe Checkout.
router.post('/plan/checkout', requireSellerOwner, checkSchema({ planid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const planid = matchedData(req).planid as number;
    await assertPlanCapacity(req.sellerId as number, planid);
    const out = await startPlanCheckout(req.sellerId as number, planid, req.userId as number);
    res.json({ ...out, plan: out.started ? await planForSeller(req.sellerId as number) : undefined });
  } catch (err) { fail(res, err); }
});

router.post('/plan/portal', requireSellerOwner, async (req: Request, res: Response) => {
  try { res.json(await startBillingPortal(req.sellerId as number)); } catch (err) { fail(res, err); }
});

router.post('/plan/cancel', requireSellerOwner, async (req: Request, res: Response) => {
  try {
    const out = await cancelPlan(req.sellerId as number);
    res.json({ ...out, plan: await planForSeller(req.sellerId as number) });
  } catch (err) { fail(res, err); }
});

// Kept for free/trial changes. A paid plan must go through the checkout endpoint.
router.put('/plan', requireSellerOwner, checkSchema({ planid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const planid = matchedData(req).planid as number;
  try {
    const plan = (await client.query(`SELECT planid, monthly_fee, trial_days FROM vendor_plans WHERE planid = $1 AND active`, [planid])).rows[0];
    if (!plan) return res.status(404).json({ error: 'Plan not found' });
    await assertPlanCapacity(req.sellerId as number, planid);
    const existing = ((await client.query(`SELECT 1 FROM seller_subscriptions WHERE seller_id = $1`, [req.sellerId]))?.rowCount ?? 0) > 0;
    if (Number(plan.monthly_fee) > 0 && (existing || Number(plan.trial_days) === 0)) {
      return res.status(409).json({ error: 'This plan is billed monthly. Use the subscription checkout to switch.', code: 'PLAN_CHECKOUT_REQUIRED' });
    }
    if (Number(plan.monthly_fee) === 0) {
      // Going free ends an active paid subscription rather than leaving Stripe billing in the background.
      await startPlanCheckout(req.sellerId as number, planid, req.userId as number);
    } else {
      const trialEnds = new Date(Date.now() + Number(plan.trial_days) * 86_400_000).toISOString().slice(0, 10);
      await applySubscription({ sellerId: req.sellerId as number, planid, status: 'trial', trialEnds, currentPeriodEnd: trialEnds });
    }
    res.json({ plan: await planForSeller(req.sellerId as number) });
  } catch (err) { fail(res, err); }
});

router.get('/capabilities', async (req: Request, res: Response) => {
  try {
    const overrides = new Map((await client.query(`SELECT capability, enabled FROM seller_capability_overrides WHERE seller_id = $1`, [req.sellerId])).rows.map(r => [r.capability, r.enabled]));
    const pending = new Set((await client.query(`SELECT capability FROM seller_access_requests WHERE seller_id = $1 AND status = 'pending'`, [req.sellerId])).rows.map(r => r.capability));
    res.json({ capabilities: CAPABILITIES.map(c => ({ capability: c, enabled: overrides.get(c) !== false, requested: pending.has(c), available: isCapabilityAvailable(c) })) });
  } catch (err) { fail(res, err); }
});

router.post('/access-requests', requireSellerOwner, requireSellerSubscription, checkSchema({
  capability: { in: ['body'], isIn: { options: [CAPABILITIES] } },
  reason: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 1000 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (!isCapabilityAvailable(String(d.capability))) {
    return res.status(400).json({ error: 'That part of the dashboard is not available yet.', code: 'CAPABILITY_NOT_AVAILABLE' });
  }
  try {
    if (await capabilityEnabled(req.sellerId as number, d.capability as string)) return res.status(400).json({ error: 'That capability is already enabled' });
    const dup = await client.query(`SELECT 1 FROM seller_access_requests WHERE seller_id = $1 AND capability = $2 AND status = 'pending'`, [req.sellerId, d.capability]);
    if (dup.rowCount) return res.status(409).json({ error: 'You already have a pending request for this' });
    const r = await client.query(`INSERT INTO seller_access_requests (seller_id, capability, reason) VALUES ($1,$2,$3) RETURNING requestid`, [req.sellerId, d.capability, d.reason ?? null]);
    res.status(201).json({ requestid: r.rows[0].requestid });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ AI copy helper
router.get('/ai', requireSellerOwner, requireCapability('ai_studio'), async (_req: Request, res: Response) => {
  res.json({ configured: aiConfigured(), model: aiModel() });
});

router.post('/ai/generate', requireSellerOwner, requireCapability('ai_studio'), requireSellerSubscription,
  keyedLimiter(20, 60 * 60, (req: Request) => `sellerai:${req.sellerId ?? clientIp(req)}`, 'Too many AI requests. Please try again later.'),
  async (req: Request, res: Response) => {
  if (!aiConfigured()) return res.status(503).json({ error: 'AI is not configured on this store.', code: 'AI_NOT_CONFIGURED' });
  const prompt = String(req.body?.prompt ?? '').trim().slice(0, 4000);
  const kind = String(req.body?.kind ?? 'product description').slice(0, 40);
  if (prompt.length < 3) return res.status(400).json({ error: 'Write a prompt first' });
  try {
    res.json({ text: await generateAi({ prompt, kind }) });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ sponsored placements
router.get('/boosts', requireSellerOwner, requireCapability('boosts'), async (req: Request, res: Response) => {
  try {
    const campaigns = (await client.query(
      `SELECT c.*, p.title, p.archived_at,
              (SELECT imglink FROM productimages i WHERE i.productid = c.productid AND i.isprimary LIMIT 1) AS imglink,
              (SELECT COALESCE(SUM(amount),0) FROM boost_charges bc WHERE bc.campaignid = c.campaignid) AS charged,
              (SELECT COUNT(*)::int FROM boost_events e WHERE e.campaignid = c.campaignid AND e.kind = 'impression') AS impressions,
              (SELECT COUNT(*)::int FROM boost_events e WHERE e.campaignid = c.campaignid AND e.kind = 'click') AS clicks
       FROM boost_campaigns c JOIN products p ON p.productid = c.productid
       WHERE c.seller_id = $1 ORDER BY c.campaignid DESC`, [req.sellerId])).rows;
    const bal = await sellerBalance(req.sellerId as number);
    res.json({ campaigns, available: bal.available, charges: bal.charges });
  } catch (err) { fail(res, err); }
});

router.post('/boosts', requireSellerOwner, requireCapability('boosts'), requireSellerSubscription, checkSchema({
  productid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  daily_rate: { in: ['body'], isFloat: { options: { min: 1, max: 4 } }, toFloat: true },
  days: { in: ['body'], isInt: { options: { min: 1, max: 30 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const product = (await client.query(
      `SELECT productid FROM products WHERE productid = $1 AND seller_id = $2 AND archived_at IS NULL`, [d.productid, req.sellerId])).rows[0];
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const total = Math.round(Number(d.daily_rate) * Number(d.days) * 100) / 100;
    const out = await withTransaction(async conn => {
      // Lock the seller row so a boost cannot race a payout or a settlement run and overspend.
      await conn.query(`SELECT seller_id FROM sellers WHERE seller_id = $1 FOR UPDATE`, [req.sellerId]);
      const bal = await sellerBalance(req.sellerId as number, conn);
      if (total > bal.available + 0.001) throw new CheckoutError('INVALID_STATE', `A boost of ${total.toFixed(2)} needs available earnings. Only ${bal.available.toFixed(2)} is available.`);
      const c = await conn.query(
        `INSERT INTO boost_campaigns (seller_id, productid, daily_rate, starts_on, ends_on)
         VALUES ($1,$2,$3,CURRENT_DATE,CURRENT_DATE + ($4::int - 1)) RETURNING *`,
        [req.sellerId, d.productid, d.daily_rate, d.days]);
      await conn.query(`INSERT INTO boost_charges (campaignid, seller_id, amount) VALUES ($1,$2,$3)`, [c.rows[0].campaignid, req.sellerId, total]);
      return c.rows[0];
    });
    res.status(201).json({ campaign: out, charged: total });
  } catch (err) { fail(res, err); }
});

router.delete('/boosts/:id', requireSellerOwner, requireCapability('boosts'), requireSellerSubscription, checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`UPDATE boost_campaigns SET status = 'cancelled' WHERE campaignid = $1 AND seller_id = $2 AND status = 'active' RETURNING campaignid`, [matchedData(req).id, req.sellerId]);
    if (!r.rowCount) return res.status(404).json({ error: 'Active campaign not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ the seller's team
router.use('/team', requireSellerOwner, requireCapability('staff'));

router.get('/team', async (req: Request, res: Response) => {
  try {
    const plan = await planForSeller(req.sellerId as number);
    const staff = (await client.query(
      `SELECT ss.staffid, ss.userid, ss.position, ss.permissions, ss.active, ss.createdat, ss.last_seen_at, u.email, u.username
       FROM seller_staff ss JOIN users u ON u.userid = ss.userid WHERE ss.seller_id = $1 ORDER BY ss.createdat`, [req.sellerId])).rows;
    res.json({ staff, plan: { staffLimit: plan.staffLimit }, usage: { staff: staff.filter(s => s.active).length } });
  } catch (err) { fail(res, err); }
});

router.get('/team/:id/activity', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const member = (await client.query(
      `SELECT staffid, userid, position FROM seller_staff WHERE staffid = $1 AND seller_id = $2`, [matchedData(req).id, req.sellerId])).rows[0];
    if (!member) return res.status(404).json({ error: 'Team member not found' });
    const activity = (await client.query(
      `SELECT activityid, action, detail, createdat FROM seller_activity WHERE staffid = $1 ORDER BY activityid DESC LIMIT 50`,
      [member.staffid])).rows;
    res.json({ member, activity });
  } catch (err) { fail(res, err); }
});

router.post('/team', requireSellerSubscription, checkSchema({
  email: { in: ['body'], isEmail: true, trim: true, isLength: { options: { max: 128 } } },
  position: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 60 } } },
  permissions,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const plan = await planForSeller(req.sellerId as number);
    const active = await staffCount(req.sellerId as number);
    if (plan.staffLimit !== null && active >= plan.staffLimit) return res.status(409).json({ error: `Your plan allows ${plan.staffLimit} staff member(s). Upgrade to add more.` });
    const owner = (await client.query(`SELECT userid FROM sellers WHERE seller_id = $1`, [req.sellerId])).rows[0];
    const u = (await client.query(`SELECT userid, role FROM users WHERE lower(email) = lower($1) AND NOT is_guest AND deleted_at IS NULL`, [d.email])).rows[0];
    if (!u) return res.status(404).json({ error: 'No customer account uses that email. Ask them to sign up first.' });
    if (u.userid === owner?.userid) return res.status(400).json({ error: 'That is your own account.' });
    if (u.role === 'admin') return res.status(400).json({ error: 'Administrator accounts cannot be shop staff.' });
    if ((await client.query(`SELECT 1 FROM sellers WHERE userid = $1`, [u.userid])).rowCount) return res.status(409).json({ error: 'That account already has its own shop.' });
    if ((await client.query(`SELECT 1 FROM seller_staff WHERE userid = $1`, [u.userid])).rowCount) return res.status(409).json({ error: 'That account already works for a shop.' });
    const perms = d.permissions && typeof d.permissions === 'object' ? d.permissions as Record<string, boolean> : { orders: true, returns: true, messages: true };
    const r = await client.query(
      `INSERT INTO seller_staff (seller_id, userid, position, permissions) VALUES ($1,$2,$3,$4::jsonb) RETURNING staffid`,
      [req.sellerId, u.userid, d.position ?? null, JSON.stringify(perms)]);
    const shop = (await client.query(`SELECT company_name FROM sellers WHERE seller_id = $1`, [req.sellerId])).rows[0]?.company_name;
    await accountMail('seller_staff_added', d.email, `You can now work in ${shop}`,
      `<p>You were added to the team for <strong>${shop}</strong>.</p><p><a href="${siteUrl()}/seller">Open the seller dashboard</a></p>`);
    res.status(201).json({ staffid: r.rows[0].staffid });
  } catch (err) { fail(res, err); }
});

router.patch('/team/:id', requireSellerSubscription, checkSchema({
  id: idParam,
  position: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 60) } },
  permissions, active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const b = req.body ?? {};
  const staffid = matchedData(req).id as number;
  try {
    const member = (await client.query(`SELECT userid, active FROM seller_staff WHERE staffid = $1 AND seller_id = $2`, [staffid, req.sellerId])).rows[0];
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    if (b.active === true && member.active === false) {
      const plan = await planForSeller(req.sellerId as number);
      const active = await staffCount(req.sellerId as number);
      if (plan.staffLimit !== null && active >= plan.staffLimit) return res.status(409).json({ error: `Your plan allows ${plan.staffLimit} staff member(s).` });
    }
    const sets: string[] = [];
    const args: unknown[] = [staffid];
    if (b.position !== undefined) { args.push(b.position ? String(b.position).trim() : null); sets.push(`position = $${args.length}`); }
    if (b.permissions !== undefined) { args.push(JSON.stringify(b.permissions ?? {})); sets.push(`permissions = $${args.length}::jsonb`); }
    if (b.active !== undefined) { args.push(Boolean(b.active)); sets.push(`active = $${args.length}`); }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    await client.query(`UPDATE seller_staff SET ${sets.join(', ')} WHERE staffid = $1`, args);
    if (b.active === false) await client.query(`UPDATE users SET token_version = token_version + 1 WHERE userid = $1`, [member.userid]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.delete('/team/:id', requireSellerSubscription, checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const member = (await client.query(`DELETE FROM seller_staff WHERE staffid = $1 AND seller_id = $2 RETURNING userid`, [matchedData(req).id, req.sellerId])).rows[0];
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    await client.query(`UPDATE users SET token_version = token_version + 1 WHERE userid = $1`, [member.userid]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
