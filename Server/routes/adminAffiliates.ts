import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { accountMail } from '../lib/mailer';
import { siteUrl } from '../lib/store';
import { affiliateStats, approvePendingConversions, payAffiliate } from '../lib/affiliates';
import { toHttp } from '../lib/errors';

/** Affiliate applications, conversion approval and payouts. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

router.get('/affiliates', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['pending', 'approved', 'rejected', 'suspended']] } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid status' });
  const status = matchedData(req).status as string | undefined;
  try {
    const rows = (await client.query(
      `SELECT a.*, u.email, u.username,
              (SELECT COUNT(*)::int FROM affiliate_clicks c WHERE c.affiliateid = a.affiliateid) AS clicks,
              (SELECT COUNT(*)::int FROM affiliate_conversions v WHERE v.affiliateid = a.affiliateid) AS conversions,
              (SELECT COALESCE(SUM(commission),0) FROM affiliate_conversions v WHERE v.affiliateid = a.affiliateid AND v.status IN ('approved','paid')) AS earned,
              (SELECT COALESCE(SUM(amount),0) FROM affiliate_payouts p WHERE p.affiliateid = a.affiliateid) AS paid
       FROM affiliates a JOIN users u ON u.userid = a.userid
       ${status ? 'WHERE a.status = $1' : ''}
       ORDER BY a.affiliateid DESC LIMIT 1000`, status ? [status] : [])).rows;
    res.json({ affiliates: rows });
  } catch (err) { fail(res, err); }
});

router.get('/affiliates/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const aid = matchedData(req).id;
  try {
    const affiliate = (await client.query(
      `SELECT a.*, u.email, u.username FROM affiliates a JOIN users u ON u.userid = a.userid WHERE a.affiliateid = $1`, [aid])).rows[0];
    if (!affiliate) return res.status(404).json({ error: 'Affiliate not found' });
    const [stats, conversions, payouts] = await Promise.all([
      affiliateStats(aid),
      client.query(
        `SELECT c.*, o.orderstatus, o.createdat AS order_created FROM affiliate_conversions c JOIN orders o ON o.orderid = c.orderid WHERE c.affiliateid = $1 ORDER BY c.conversionid DESC LIMIT 100`, [aid]),
      client.query(`SELECT * FROM affiliate_payouts WHERE affiliateid = $1 ORDER BY payoutid DESC LIMIT 100`, [aid]),
    ]);
    res.json({ affiliate, stats, conversions: conversions.rows, payouts: payouts.rows });
  } catch (err) { fail(res, err); }
});

router.post('/affiliates/:id/decision', checkSchema({
  id,
  status: { in: ['body'], isIn: { options: [['approved', 'rejected', 'suspended']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
  commission_percent: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the decision and try again' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE affiliates SET status = $2, decision_note = $3, decided_at = now(),
              commission_percent = CASE WHEN $4::numeric IS NULL THEN commission_percent ELSE $4::numeric END
       WHERE affiliateid = $1 RETURNING userid, code, status`, [d.id, d.status, d.note ?? null, d.commission_percent ?? null]);
    const affiliate = r.rows[0];
    if (!affiliate) return res.status(404).json({ error: 'Affiliate not found' });
    const user = (await client.query(`SELECT email, username FROM users WHERE userid = $1`, [affiliate.userid])).rows[0];
    if (user?.email) {
      const link = `${siteUrl()}/affiliate`;
      if (d.status === 'approved') {
        const code = affiliate.code as string;
        await accountMail('affiliate_approved', user.email, 'You are an affiliate',
          `<p>Your affiliate link is ready: <a href="${siteUrl()}/?aff=${encodeURIComponent(code)}">${siteUrl()}/?aff=${encodeURIComponent(code)}</a></p><p><a href="${link}">Open your affiliate dashboard</a></p>`);
      } else if (d.status === 'rejected') {
        await accountMail('affiliate_rejected', user.email, 'Affiliate application update',
          `<p>Your affiliate application was not approved.${d.note ? ` Note from the store: ${String(d.note)}` : ''}</p>`);
      }
    }
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.put('/affiliates/:id/commission', checkSchema({
  id, commission_percent: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Commission must be between 0 and 100' });
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE affiliates SET commission_percent = $2 WHERE affiliateid = $1 RETURNING affiliateid`, [d.id, d.commission_percent ?? null]);
    if (!r.rowCount) return res.status(404).json({ error: 'Affiliate not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/affiliates/:id/approve-conversions', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try { res.json({ approved: await approvePendingConversions(matchedData(req).id) }); } catch (err) { fail(res, err); }
});

router.post('/affiliates/:id/payouts', checkSchema({
  id,
  method: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 40 } } },
  reference: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 120 } } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Say how it was paid' });
  const d = matchedData(req);
  try {
    const out = await payAffiliate(d.id, { method: d.method, reference: d.reference, note: d.note, by: req.adminId as number });
    res.status(201).json(out);
  } catch (err) { fail(res, err); }
});

export default router;
