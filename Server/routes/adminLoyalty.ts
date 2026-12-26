import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { loyaltySettings } from '../lib/loyalty';

/** Loyalty programme settings and the current top balances. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const numeric = (min: number, max: number) => ({ in: ['body' as const], isFloat: { options: { min, max } }, toFloat: true as const });

router.get('/loyalty', async (_req: Request, res: Response) => {
  try {
    const [settings, members] = await Promise.all([
      loyaltySettings(),
      client.query(
        `SELECT u.userid, u.username, u.email,
                COALESCE(SUM(l.points) FILTER (WHERE l.expires_at IS NULL OR l.expires_at > CURRENT_DATE), 0)::int AS balance,
                COALESCE(SUM(l.points) FILTER (WHERE l.points > 0), 0)::int AS lifetime
         FROM users u LEFT JOIN loyalty_ledger l ON l.userid = u.userid
         GROUP BY u.userid HAVING COALESCE(SUM(l.points), 0) <> 0
         ORDER BY balance DESC LIMIT 100`),
    ]);
    res.json({ settings, members: members.rows });
  } catch (err) { fail(res, err); }
});

router.put('/loyalty', checkSchema({
  spend_per_point: numeric(0.01, 100_000),
  point_value: numeric(0.0001, 100),
  min_redeem: { in: ['body'], isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
  expiry_days: { in: ['body'], isInt: { options: { min: 1, max: 3650 } }, toInt: true },
  silver_from: { in: ['body'], isInt: { options: { min: 0, max: 100_000_000 } }, toInt: true },
  gold_from: { in: ['body'], isInt: { options: { min: 0, max: 100_000_000 } }, toInt: true },
  platinum_from: { in: ['body'], isInt: { options: { min: 0, max: 100_000_000 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the loyalty settings' });
  const d = matchedData(req);
  if (!(Number(d.silver_from) <= Number(d.gold_from) && Number(d.gold_from) <= Number(d.platinum_from))) {
    return res.status(400).json({ error: 'Tier thresholds must increase: Silver, then Gold, then Platinum.' });
  }
  try {
    await client.query(
      `UPDATE loyalty_settings SET spend_per_point = $1, point_value = $2, min_redeem = $3, expiry_days = $4,
              silver_from = $5, gold_from = $6, platinum_from = $7, updatedat = now() WHERE id`,
      [d.spend_per_point, d.point_value, d.min_redeem, d.expiry_days, d.silver_from, d.gold_from, d.platinum_from]);
    res.json({ settings: await loyaltySettings() });
  } catch (err) { fail(res, err); }
});

export default router;
