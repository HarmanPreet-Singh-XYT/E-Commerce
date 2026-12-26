import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { AVAILABLE_CAPABILITIES, CAPABILITIES, isCapabilityAvailable } from '../lib/capabilities';
import { assertPlanCapacity, planForSeller } from '../lib/plans';
import { accountMail } from '../lib/mailer';
import { siteUrl } from '../lib/store';

/** Vendor plans, subscriptions, onboarding builder, access requests and capability overrides. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const str = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isString: true as const, trim: true as const, isLength: { options: { min, max } } });
const nullableInt = (max: number) => ({ in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max) }, errorMessage: 'Use a whole number, or empty' });
const flag = (opt = true) => ({ in: ['body' as const], ...(opt ? { optional: true as const } : {}), isBoolean: true as const, toBoolean: true as const });

// --------------------------------------------------------------------- vendor plans
const planBody = {
  name: str(2, 80),
  monthlyFee: { in: ['body' as const], optional: true as const, isFloat: { options: { min: 0, max: 99_999_999 } }, toFloat: true as const },
  commissionPercent: { in: ['body' as const], optional: true as const, isFloat: { options: { min: 0, max: 100 } }, toFloat: true as const },
  productLimit: nullableInt(1_000_000), staffLimit: nullableInt(1_000_000),
  trialDays: { in: ['body' as const], optional: true as const, isInt: { options: { min: 0, max: 365 } }, toInt: true as const },
  active: flag(),
};
router.get('/vendor-plans', async (_req: Request, res: Response) => {
  try {
    res.json({ plans: (await client.query(
      `SELECT vp.*, COUNT(ss.seller_id)::int AS sellers FROM vendor_plans vp
       LEFT JOIN seller_subscriptions ss ON ss.planid = vp.planid
       GROUP BY vp.planid ORDER BY vp.monthly_fee, vp.name`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/vendor-plans', checkSchema(planBody), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the plan details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO vendor_plans (name, monthly_fee, commission_percent, product_limit, staff_limit, trial_days, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [d.name, d.monthlyFee ?? 0, d.commissionPercent ?? 10, d.productLimit ?? null, d.staffLimit ?? null, d.trialDays ?? 0, d.active ?? true]);
    res.status(201).json({ plan: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'A plan with that name already exists' });
    fail(res, err);
  }
});
router.patch('/vendor-plans/:id', checkSchema({
  id,
  name: { ...planBody.name, optional: true as const },
  monthlyFee: { ...planBody.monthlyFee, optional: true as const },
  commissionPercent: { ...planBody.commissionPercent, optional: true as const },
  productLimit: planBody.productLimit, staffLimit: planBody.staffLimit,
  trialDays: { ...planBody.trialDays, optional: true as const },
  active: flag(),
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the plan details' });
  const d = matchedData(req);
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  for (const [field, column] of [['name', 'name'], ['monthlyFee', 'monthly_fee'], ['commissionPercent', 'commission_percent'], ['trialDays', 'trial_days'], ['active', 'active']] as const) {
    if (d[field] === undefined) continue;
    args.push(d[field]); sets.push(`${column} = $${args.length}`);
  }
  for (const [field, column] of [['productLimit', 'product_limit'], ['staffLimit', 'staff_limit']] as const) {
    if (d[field] === undefined) continue;
    args.push(d[field] === null || d[field] === '' ? null : Number(d[field])); sets.push(`${column} = $${args.length}`);
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE vendor_plans SET ${sets.join(', ')} WHERE planid = $1 RETURNING *`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Plan not found' });
    res.json({ plan: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'A plan with that name already exists' });
    fail(res, err);
  }
});
router.delete('/vendor-plans/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const used = (await client.query(`SELECT COUNT(*)::int AS n FROM seller_subscriptions WHERE planid = $1`, [matchedData(req).id])).rows[0].n;
    if (used > 0) return res.status(409).json({ error: `${used} seller(s) are on this plan. Move them first.` });
    const r = await client.query(`DELETE FROM vendor_plans WHERE planid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Plan not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ subscriptions
router.get('/vendor-subscriptions', async (_req: Request, res: Response) => {
  try {
    const sellers = (await client.query(
      `SELECT s.seller_id, s.company_name, s.status AS seller_status, s.commission_percent AS custom_commission,
              ss.status AS subscription_status, vp.planid, vp.name AS plan, vp.monthly_fee, vp.commission_percent, vp.product_limit,
              to_char(ss.trial_ends, 'YYYY-MM-DD') AS trial_ends, to_char(ss.current_period_end, 'YYYY-MM-DD') AS current_period_end,
              (SELECT COUNT(*)::int FROM products p WHERE p.seller_id = s.seller_id AND p.archived_at IS NULL) AS products
       FROM sellers s
       LEFT JOIN seller_subscriptions ss ON ss.seller_id = s.seller_id
       LEFT JOIN vendor_plans vp ON vp.planid = ss.planid
       ORDER BY s.company_name LIMIT 1000`)).rows;
    res.json({ sellers });
  } catch (err) { fail(res, err); }
});
router.put('/sellers/:id/plan', checkSchema({
  id, planid: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 1 } }, toInt: true },
  status: { in: ['body'], optional: true, isIn: { options: [['trial', 'active', 'past_due', 'cancelled']] } },
  trialEnds: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
  currentPeriodEnd: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the subscription details' });
  const b = req.body ?? {};
  const sellerId = matchedData(req).id as number;
  try {
    if (!(await client.query(`SELECT 1 FROM sellers WHERE seller_id = $1`, [sellerId])).rowCount) return res.status(404).json({ error: 'Seller not found' });
    const planid = b.planid === null ? null : b.planid ? Number(b.planid) : null;
    if (planid && !(await client.query(`SELECT 1 FROM vendor_plans WHERE planid = $1`, [planid])).rowCount) return res.status(404).json({ error: 'Plan not found' });
    const status = b.status ?? 'active';
    // A shop cannot move to a plan it has already outgrown (cancelling is always allowed).
    if (planid && status !== 'cancelled') await assertPlanCapacity(sellerId, planid);
    if (planid === null) {
      await client.query(`DELETE FROM seller_subscriptions WHERE seller_id = $1`, [sellerId]);
    } else {
      await client.query(
        `INSERT INTO seller_subscriptions (seller_id, planid, status, trial_ends, current_period_end)
         VALUES ($1,$2,$3,COALESCE($4::date, CURRENT_DATE + interval '1 month'),COALESCE($5::date, CURRENT_DATE + interval '1 month'))
         ON CONFLICT (seller_id) DO UPDATE SET planid = EXCLUDED.planid, status = EXCLUDED.status,
           trial_ends = COALESCE($4::date, seller_subscriptions.trial_ends),
           current_period_end = COALESCE($5::date, seller_subscriptions.current_period_end), updatedat = now()`,
        [sellerId, planid, status, b.trialEnds ?? null, b.currentPeriodEnd ?? null]);
    }
    res.json({ plan: await planForSeller(sellerId) });
  } catch (err) { fail(res, err); }
});

// -------------------------------------------------------------- onboarding builder
const fieldList = {
  in: ['body' as const],
  custom: {
    options: (v: unknown) => Array.isArray(v) && v.length <= 20 && v.every(f => {
      if (!f || typeof f !== 'object') return false;
      const x = f as Record<string, unknown>;
      return typeof x.key === 'string' && /^[a-z0-9_]{1,40}$/.test(x.key)
        && new Set((v as Record<string, unknown>[]).map(y => y.key)).size === v.length
        && typeof x.label === 'string' && x.label.length >= 1 && x.label.length <= 120
        && ['text', 'textarea', 'select', 'checkbox', 'file'].includes(String(x.type))
        && (!x.options || (Array.isArray(x.options) && x.options.length <= 20 && x.options.every(o => typeof o === 'string' && o.length <= 80)));
    }),
    errorMessage: 'Each field needs a key, a label and a type (text, textarea, select, checkbox, file)',
  },
};
router.get('/onboarding-steps', async (_req: Request, res: Response) => {
  try { res.json({ steps: (await client.query(`SELECT stepid, title, fields, required, sort_order, active FROM onboarding_steps ORDER BY sort_order, stepid`)).rows }); }
  catch (err) { fail(res, err); }
});
router.post('/onboarding-steps', checkSchema({
  title: str(2, 120), fields: fieldList, required: flag(), sortOrder: { in: ['body'], optional: true, isInt: { options: { min: 0, max: 1000 } }, toInt: true }, active: flag(),
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the step details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO onboarding_steps (title, fields, required, sort_order, active) VALUES ($1,$2::jsonb,$3,$4,$5) RETURNING *`,
      [d.title, JSON.stringify(d.fields ?? []), d.required ?? true, d.sortOrder ?? 0, d.active ?? true]);
    res.status(201).json({ step: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.patch('/onboarding-steps/:id', checkSchema({
  id, title: { ...str(2, 120), optional: true as const }, fields: { ...fieldList, optional: true as const }, required: flag(), sortOrder: { in: ['body'], optional: true, isInt: { options: { min: 0, max: 1000 } }, toInt: true }, active: flag(),
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the step details' });
  const d = matchedData(req);
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  if (d.title !== undefined) { args.push(d.title); sets.push(`title = $${args.length}`); }
  if (d.fields !== undefined) { args.push(JSON.stringify(d.fields)); sets.push(`fields = $${args.length}::jsonb`); }
  if (d.required !== undefined) { args.push(Boolean(d.required)); sets.push(`required = $${args.length}`); }
  if (d.sortOrder !== undefined) { args.push(Number(d.sortOrder)); sets.push(`sort_order = $${args.length}`); }
  if (d.active !== undefined) { args.push(Boolean(d.active)); sets.push(`active = $${args.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE onboarding_steps SET ${sets.join(', ')} WHERE stepid = $1 RETURNING *`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Step not found' });
    res.json({ step: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/onboarding-steps/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM onboarding_steps WHERE stepid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Step not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------- access requests and overrides
router.get('/access-requests', checkSchema({ status: { in: ['query'], optional: true, isIn: { options: [['pending', 'approved', 'rejected']] } } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const status = matchedData(req).status;
  const args: unknown[] = [];
  const where = status ? (args.push(status), `WHERE r.status = $1`) : '';
  try {
    res.json({ requests: (await client.query(
      `SELECT r.requestid, r.seller_id, r.capability, r.reason, r.status, r.createdat, r.decided_at,
              s.company_name, u.email AS decided_by_email
       FROM seller_access_requests r JOIN sellers s ON s.seller_id = r.seller_id
       LEFT JOIN users u ON u.userid = r.decided_by ${where}
       ORDER BY (r.status = 'pending') DESC, r.createdat DESC LIMIT 200`, args)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/access-requests/:id/decision', checkSchema({ id, status: { in: ['body'], isIn: { options: [['approved', 'rejected']] } } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  let sellerId: number | null = null;
  let capability = '';
  try {
    await withTransaction(async conn => {
      const r = (await conn.query(`SELECT * FROM seller_access_requests WHERE requestid = $1 FOR UPDATE`, [d.id])).rows[0];
      if (!r) throw new CheckoutError('NOT_FOUND', 'Request not found');
      if (r.status !== 'pending') throw new CheckoutError('INVALID_STATE', 'That request has already been decided');
      sellerId = r.seller_id;
      capability = r.capability;
      await conn.query(`UPDATE seller_access_requests SET status = $2, decided_by = $3, decided_at = now() WHERE requestid = $1`, [d.id, d.status, req.adminId]);
      if (d.status === 'approved') {
        await conn.query(
          `INSERT INTO seller_capability_overrides (seller_id, capability, enabled) VALUES ($1,$2,true)
           ON CONFLICT (seller_id, capability) DO UPDATE SET enabled = true, updatedat = now()`, [r.seller_id, r.capability]);
      }
    });
    if (sellerId) {
      const s = (await client.query(
        `SELECT s.company_name, COALESCE(u.email, s.email) AS email FROM sellers s LEFT JOIN users u ON u.userid = s.userid WHERE s.seller_id = $1`, [sellerId])).rows[0];
      if (s?.email) {
        const link = `${siteUrl()}/seller/access`;
        await accountMail(`access_request_${d.status}`, s.email,
          d.status === 'approved' ? `Access enabled: ${capability}` : `Access request declined: ${capability}`,
          `<p>${d.status === 'approved' ? `The store turned on <strong>${capability}</strong> for ${s.company_name}.` : `The store declined your request for <strong>${capability}</strong>.`}</p><p><a href="${link}">Open Access</a></p>`);
      }
    }
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.get('/sellers/:id/capabilities', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const sid = matchedData(req).id as number;
  try {
    if (!(await client.query(`SELECT 1 FROM sellers WHERE seller_id = $1`, [sid])).rowCount) return res.status(404).json({ error: 'Seller not found' });
    const overrides = new Map((await client.query(`SELECT capability, enabled FROM seller_capability_overrides WHERE seller_id = $1`, [sid])).rows.map(r => [r.capability, r.enabled]));
    const pending = new Set((await client.query(`SELECT capability FROM seller_access_requests WHERE seller_id = $1 AND status = 'pending'`, [sid])).rows.map(r => r.capability));
    res.json({ capabilities: CAPABILITIES.map(c => ({ capability: c, enabled: overrides.get(c) !== false, requested: pending.has(c), available: isCapabilityAvailable(c) })) });
  } catch (err) { fail(res, err); }
});
router.patch('/sellers/:id/capabilities', checkSchema({
  id, capability: { in: ['body'], isIn: { options: [AVAILABLE_CAPABILITIES] } }, enabled: { in: ['body'], isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    if (!(await client.query(`SELECT 1 FROM sellers WHERE seller_id = $1`, [d.id])).rowCount) return res.status(404).json({ error: 'Seller not found' });
    await client.query(
      `INSERT INTO seller_capability_overrides (seller_id, capability, enabled) VALUES ($1,$2,$3)
       ON CONFLICT (seller_id, capability) DO UPDATE SET enabled = EXCLUDED.enabled, updatedat = now()`, [d.id, d.capability, d.enabled]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
