import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { tokenFrom, verifyQuoteToken, verifyToken } from '../lib/auth';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** Public "price on request" enquiries and the signed accept/decline links. Admin handling lives in adminQuotes. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

router.post('/quotes',
  keyedLimiter(5, 60 * 60, req => `quote:${clientIp(req)}`, 'Too many quote requests. Please try again later.'),
  checkSchema({
    productid: { in: ['body'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
    quantity: { in: ['body'], optional: true, isInt: { options: { min: 1, max: 99 } }, toInt: true },
    email: { in: ['body'], isEmail: true, normalizeEmail: false, isLength: { options: { max: 128 } }, trim: true },
    message: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 2000 } } },
  }),
  async (req: Request, res: Response) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Please check your email and message' });
    const d = matchedData(req);
    try {
      const p = (await client.query(`SELECT title, price_on_request FROM products WHERE productid = $1 AND archived_at IS NULL AND online_store`, [d.productid])).rows[0];
      if (!p) return res.status(404).json({ error: 'Product not found' });
      if (!p.price_on_request) return res.status(400).json({ error: 'This product has a fixed price; add it to your cart instead.' });
      // Not behind requireUser (visitors may ask too), so link the request to the customer when they are signed in.
      const who = await verifyToken(tokenFrom(req));
      const q = await client.query(
        `INSERT INTO quotes (userid, email, productid, quantity, message) VALUES ($1,$2,$3,$4,$5) RETURNING quoteid`,
        [who?.userId ?? null, String(d.email).toLowerCase(), d.productid, d.quantity ?? 1, d.message ?? null]);
      res.status(201).json({ quoteid: q.rows[0].quoteid, message: 'Your request has been sent. We will email you an offer.' });
    } catch (err) { fail(res, err); }
  });

// The storefront confirms with a button press (a POST), so a mail scanner opening the link cannot accept for them.
router.post('/quotes/:id/decision', checkSchema({
  id: { in: ['params'], isInt: { options: { min: 1 } }, toInt: true },
  token: { in: ['body'], isString: true, isLength: { options: { min: 20, max: 600 } } },
  decision: { in: ['body'], isIn: { options: [['accept', 'decline']] } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'This link is not valid' });
  const d = matchedData(req);
  const quoteid = d.id as number;
  if (verifyQuoteToken(d.token as string) !== quoteid) return res.status(400).json({ error: 'This link is not valid or has expired' });
  try {
    const status = d.decision === 'accept' ? 'accepted' : 'declined';
    const r = await client.query(
      `UPDATE quotes SET status = $2::text, accepted_at = CASE WHEN $2::text = 'accepted' THEN now() ELSE accepted_at END, updatedat = now()
       WHERE quoteid = $1 AND status = 'offer_sent'`, [quoteid, status]);
    if (!r.rowCount) return res.status(409).json({ error: 'This offer is no longer open' });
    res.json({ ok: true, status });
  } catch (err) { fail(res, err); }
});

export default router;
