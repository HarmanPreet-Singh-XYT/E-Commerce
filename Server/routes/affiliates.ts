import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { requireUser } from '../lib/auth';
import { getConfig } from '../lib/config';
import { toHttp } from '../lib/errors';
import { affiliateForUser, affiliateStats, applyAffiliate, recordAffiliateClick } from '../lib/affiliates';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** Affiliate programme: public link tracking, applications and the affiliate's own dashboard. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const codeField = { in: ['body' as const], isString: true, trim: true, toLowerCase: true, isLength: { options: { min: 3, max: 32 } } };

router.get('/config', (_req, res) => {
  const cfg = getConfig();
  res.set('Cache-Control', 'public, max-age=300').json({ cookieDays: cfg.affiliateCookieDays, commissionPercent: cfg.affiliateCommissionPercent });
});

// A click is recorded from the browser that followed a link. Answer the same way for unknown codes so they cannot be probed.
router.post('/click', keyedLimiter(60, 60 * 60, (req: Request) => `affclick:${clientIp(req)}`, 'Too many requests.'), checkSchema({ code: codeField }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(204).end();
  try { await recordAffiliateClick({ code: matchedData(req).code, ip: clientIp(req), userAgent: req.headers['user-agent'], referer: req.headers.referer }); }
  catch (err) { console.error('affiliate click', err); }
  res.status(204).end();
});

router.get('/me', requireUser, async (req: Request, res: Response) => {
  try {
    const affiliate = await affiliateForUser(req.userId as number);
    if (!affiliate) return res.json({ affiliate: null });
    const [stats, payouts] = affiliate.status === 'approved'
      ? await Promise.all([
        affiliateStats(affiliate.affiliateid),
        client.query(`SELECT payoutid, amount, method, reference, createdat FROM affiliate_payouts WHERE affiliateid = $1 ORDER BY payoutid DESC LIMIT 50`, [affiliate.affiliateid]),
      ])
      : [null, { rows: [] }];
    res.json({ affiliate, stats, payouts: payouts.rows });
  } catch (err) { fail(res, err); }
});

router.post('/apply', requireUser, keyedLimiter(5, 24 * 60 * 60, req => `affapply:${req.userId}`, 'Too many applications. Please try again tomorrow.'), checkSchema({
  payout_details: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 1000 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the details and try again.' });
  try {
    res.status(201).json({ affiliate: await applyAffiliate(req.userId as number, matchedData(req).payout_details ?? null) });
  } catch (err) { fail(res, err); }
});

router.get('/stats', requireUser, async (req: Request, res: Response) => {
  try {
    const affiliate = await affiliateForUser(req.userId as number);
    if (!affiliate) return res.status(404).json({ error: 'You are not an affiliate.' });
    res.json({ stats: await affiliateStats(affiliate.affiliateid) });
  } catch (err) { fail(res, err); }
});

export default router;
