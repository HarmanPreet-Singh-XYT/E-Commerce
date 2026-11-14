import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { verifyQuoteToken } from '../lib/auth';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** Public "price on request" enquiries and the signed accept/decline links. Admin handling lives in adminQuotes. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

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
      const q = await client.query(
        `INSERT INTO quotes (userid, email, productid, quantity, message) VALUES ($1,$2,$3,$4,$5) RETURNING quoteid`,
        [req.userId ?? null, String(d.email).toLowerCase(), d.productid, d.quantity ?? 1, d.message ?? null]);
      res.status(201).json({ quoteid: q.rows[0].quoteid, message: 'Your request has been sent. We will email you an offer.' });
    } catch (err) { fail(res, err); }
  });

const resultPage = (title: string, message: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:system-ui,sans-serif;max-width:520px;margin:10vh auto;padding:0 20px;color:#111">
<h1 style="font-size:22px">${esc(title)}</h1><p style="color:#444">${esc(message)}</p></body></html>`;

const decide = async (req: Request, res: Response, status: 'accepted' | 'declined') => {
  const quoteid = Number(req.params.id);
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!Number.isInteger(quoteid) || verifyQuoteToken(token) !== quoteid) {
    return res.status(400).send(resultPage('This link is not valid', 'The offer link is incomplete or has expired. Contact the store and we can send another.'));
  }
  try {
    const r = await client.query(
       `UPDATE quotes SET status = $2::text, accepted_at = CASE WHEN $2::text = 'accepted' THEN now() ELSE accepted_at END, updatedat = now()
       WHERE quoteid = $1 AND status = 'offer_sent' RETURNING offered_price`,
      [quoteid, status]);
    if (!r.rowCount) return res.status(409).send(resultPage('This offer is no longer open', 'It may already have been accepted, declined or closed.'));
    res.send(resultPage(status === 'accepted' ? 'Offer accepted' : 'Offer declined',
      status === 'accepted' ? 'Thank you. The store will contact you to arrange payment and delivery.' : 'Thank you for letting us know.'));
  } catch (err) {
    console.error(err);
    res.status(500).send(resultPage('Something went wrong', 'Please try again in a moment.'));
  }
};
router.get('/quotes/:id/accept', (req, res) => decide(req, res, 'accepted'));
router.get('/quotes/:id/decline', (req, res) => decide(req, res, 'declined'));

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
