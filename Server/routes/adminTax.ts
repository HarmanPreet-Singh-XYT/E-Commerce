import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { getConfig } from '../lib/config';

/** Tax rates by destination. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

const COUNTRY = `^([A-Za-z]{2}|\\*)$`;

const rateSchema = checkSchema({
  country: { in: ['body'], isString: true, trim: true, matches: { options: new RegExp(COUNTRY), errorMessage: 'Use a two-letter country code, or * for the fallback' }, customSanitizer: { options: (v: string) => v.trim().toUpperCase() } },
  region: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 64 } } },
  taxClass: { in: ['body'], isIn: { options: [['standard', 'reduced', 'zero', 'exempt']] } },
  ratePercent: { in: ['body'], isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
  label: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 40 } } },
  effectiveFrom: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
});

const one = async (id: number) => (await client.query(
  `SELECT taxrateid, country, region, tax_class, rate_percent, label, effective_from, active, createdat, updatedat
   FROM tax_rates WHERE taxrateid = $1`, [id])).rows[0];

// What the store charges today, so an admin can see the fallback these rates override.
router.get('/tax-rates', async (_req: Request, res: Response) => {
  try {
    const rates = (await client.query(
      `SELECT taxrateid, country, region, tax_class, rate_percent, label, effective_from, active
       FROM tax_rates ORDER BY active DESC, country, region NULLS FIRST, tax_class`)).rows;
    const cfg = getConfig();
    res.json({
      rates,
      fallback: { standard: cfg.taxRatePercent, reduced: cfg.taxReducedPercent },
      note: 'When no rate matches a destination, the store\'s configured percentages apply. Zero-rated and exempt products are always 0%.',
    });
  } catch (err) { fail(res, err); }
});

router.post('/tax-rates', rateSchema, async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the country, class and rate.' });
  const d = matchedData(req);
  try {
    const row = (await client.query(
      `INSERT INTO tax_rates (country, region, tax_class, rate_percent, label, effective_from)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING taxrateid`,
      [d.country, d.region ?? null, d.taxClass, d.ratePercent, d.label ?? 'Tax', d.effectiveFrom ?? null])).rows[0];
    res.status(201).json({ rate: await one(row.taxrateid) });
  } catch (err: any) {
    // The partial unique index is the real guard against two live rates for one destination.
    if (err?.code === '23505' || err?.code === '23P01') return res.status(409).json({ error: 'There is already an active rate for that country, region and class. Edit it instead.' });
    fail(res, err);
  }
});

router.patch('/tax-rates/:id', checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
  ratePercent: { in: ['body'], optional: true, isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
  label: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 40 } } },
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  effectiveFrom: { in: ['body'], optional: true, isISO8601: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE tax_rates SET rate_percent = COALESCE($2, rate_percent), label = COALESCE($3, label),
              active = COALESCE($4, active), effective_from = COALESCE($5::date, effective_from), updatedat = now()
       WHERE taxrateid = $1 RETURNING taxrateid`,
      [d.id, d.ratePercent ?? null, d.label ?? null, d.active ?? null, d.effectiveFrom ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Tax rate not found' });
    res.json({ rate: await one(d.id as number) });
  } catch (err) { fail(res, err); }
});

router.delete('/tax-rates/:id', checkSchema({ id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM tax_rates WHERE taxrateid = $1 RETURNING taxrateid`, [matchedData(req).id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Tax rate not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// Marks a customer exempt (or not) and records their tax id. Existing orders are untouched.
router.post('/customers/:id/tax-exempt', checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
  exempt: { in: ['body'], isBoolean: true, toBoolean: true },
  taxId: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 40 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE users SET tax_exempt = $2, tax_id = COALESCE($3, tax_id) WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL RETURNING userid, tax_exempt, tax_id`,
      [d.id, d.exempt, d.taxId ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Customer not found' });
    res.json({ customer: r.rows[0] });
  } catch (err) { fail(res, err); }
});

export default router;
