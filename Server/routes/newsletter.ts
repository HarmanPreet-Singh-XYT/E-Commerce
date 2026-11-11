import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { accountMail } from '../lib/mailer';
import { signNewsletterToken, verifyNewsletterToken } from '../lib/auth';
import { siteUrl, storeName } from '../lib/store';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** The newsletter list: anyone can join with an email address; every email carries a one-click unsubscribe link. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

router.post('/newsletter/subscribe',
  keyedLimiter(5, 60 * 60, req => `newsletter:${clientIp(req)}`, 'Too many sign-ups. Please try again later.'),
  checkSchema({ email: { in: ['body'], isEmail: true, normalizeEmail: false, isLength: { options: { max: 128 } }, trim: true } }),
  async (req: Request, res: Response) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Enter a valid email address' });
    const email = (matchedData(req).email as string).toLowerCase();
    try {
      const r = await client.query(
        `INSERT INTO newsletter_subscribers (email) VALUES ($1)
         ON CONFLICT ((lower(email))) DO UPDATE SET unsubscribed_at = NULL, subscribed_at = CASE WHEN newsletter_subscribers.unsubscribed_at IS NULL THEN newsletter_subscribers.subscribed_at ELSE now() END
         RETURNING (xmax = 0) AS fresh, (unsubscribed_at IS NULL) AS active`, [email]);
      // A welcome mail only for a brand-new subscriber; the answer is the same either way, so the list can't be probed.
      if (r.rows[0]?.fresh) {
        const link = `${siteUrl()}/unsubscribe?newsletter=${encodeURIComponent(signNewsletterToken(email))}`;
        void accountMail('newsletter_welcome', email, `You're subscribed to ${storeName()}`,
          `<p>Thanks for subscribing to ${esc(storeName())}. We'll email you about new arrivals and offers.</p><p style="color:#999;font-size:12px">Changed your mind? <a href="${esc(link)}">Unsubscribe</a> at any time.</p>`);
      }
      res.status(200).json({ message: 'Thanks for subscribing!' });
    } catch (err) { fail(res, err); }
  });

router.post('/newsletter/unsubscribe', checkSchema({ token: { in: ['body'], isString: true, isLength: { options: { min: 20, max: 600 } } } }), async (req: Request, res: Response) => {
  const email = validationResult(req).isEmpty() ? verifyNewsletterToken(matchedData(req).token) : null;
  if (!email) return res.status(400).json({ error: 'This unsubscribe link is not valid' });
  try {
    await client.query(`UPDATE newsletter_subscribers SET unsubscribed_at = now() WHERE lower(email) = $1 AND unsubscribed_at IS NULL`, [email]);
    res.json({ message: 'You have been unsubscribed' });
  } catch (err) { fail(res, err); }
});

export default router;
