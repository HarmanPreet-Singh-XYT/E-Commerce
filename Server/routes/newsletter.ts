import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { randomBytes } from 'crypto';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { accountMail } from '../lib/mailer';
import { getConfig } from '../lib/config';
import { signNewsletterToken, verifyNewsletterToken } from '../lib/auth';
import { siteUrl, storeName } from '../lib/store';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** The newsletter list: anyone can join with an email address; every email carries a one-click unsubscribe link. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const welcome = (email: string) => {
  const link = `${siteUrl()}/unsubscribe?newsletter=${encodeURIComponent(signNewsletterToken(email))}`;
  void accountMail('newsletter_welcome', email, `You're subscribed to ${storeName()}`,
    `<p>Thanks for subscribing to ${esc(storeName())}. We'll email you about new arrivals and offers.</p><p style="color:#999;font-size:12px">Changed your mind? <a href="${esc(link)}">Unsubscribe</a> at any time.</p>`);
};

const sendConfirmation = (email: string, token: string) => {
  const link = `${siteUrl()}/newsletter/confirm?token=${encodeURIComponent(token)}`;
  void accountMail('newsletter_confirm', email, `Confirm your subscription to ${storeName()}`,
    `<p>One quick step: confirm that you'd like to hear from ${esc(storeName())}.</p><p><a href="${esc(link)}" style="display:inline-block;background:#e8607c;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Confirm subscription</a></p><p style="color:#999;font-size:12px">This link works for 7 days. If you didn't sign up, you can ignore this email.</p>`);
};

router.post('/newsletter/subscribe',
  keyedLimiter(5, 60 * 60, req => `newsletter:${clientIp(req)}`, 'Too many sign-ups. Please try again later.'),
  checkSchema({ email: { in: ['body'], isEmail: true, normalizeEmail: false, isLength: { options: { max: 128 } }, trim: true } }),
  async (req: Request, res: Response) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Enter a valid email address' });
    const email = (matchedData(req).email as string).toLowerCase();
    const doubleOptIn = getConfig().newsletterDoubleOptIn;
    try {
      const existing = (await client.query(
        `SELECT subscriberid, status, confirmed_at, unsubscribed_at FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0];

      if (!existing) {
        const token = doubleOptIn ? randomBytes(32).toString('hex') : null;
        await client.query(
          `INSERT INTO newsletter_subscribers (email, status, confirm_token, confirmed_at, token_expires_at)
           VALUES ($1,$2,$3,$4,$5)`,
          [email, doubleOptIn ? 'pending' : 'confirmed', token, doubleOptIn ? null : new Date(), doubleOptIn ? new Date(Date.now() + 7 * 86_400_000) : null]);
        if (doubleOptIn && token) sendConfirmation(email, token); else welcome(email);
      } else if (existing.unsubscribed_at) {
        // Re-subscribing after leaving: ask them to confirm again (or restore straight away in single opt-in mode).
        const token = doubleOptIn ? randomBytes(32).toString('hex') : null;
        await client.query(
          `UPDATE newsletter_subscribers SET unsubscribed_at = NULL, subscribed_at = now(), status = $2, confirm_token = $3,
                  confirmed_at = $4, token_expires_at = $5 WHERE subscriberid = $1`,
          [existing.subscriberid, doubleOptIn ? 'pending' : 'confirmed', token, doubleOptIn ? null : new Date(), doubleOptIn ? new Date(Date.now() + 7 * 86_400_000) : null]);
        if (doubleOptIn && token) sendConfirmation(email, token); else welcome(email);
      } else if (doubleOptIn && existing.status === 'pending') {
        // Still waiting on a confirmation: send a fresh link (only the newest one works).
        const token = randomBytes(32).toString('hex');
        await client.query(`UPDATE newsletter_subscribers SET confirm_token = $2, token_expires_at = now() + interval '7 days' WHERE subscriberid = $1`, [existing.subscriberid, token]);
        sendConfirmation(email, token);
      }
      // The answer is the same whether or not the address was already on the list, so the list can't be probed.
      res.status(200).json({ message: doubleOptIn ? 'Check your inbox to confirm your subscription.' : 'Thanks for subscribing!' });
    } catch (err) { fail(res, err); }
  });

// The link in the confirmation email. Idempotent: clicking twice is harmless.
router.get('/newsletter/confirm', async (req: Request, res: Response) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (token.length < 20 || token.length > 200) return res.status(400).json({ error: 'This confirmation link is not valid' });
  try {
    const r = await client.query(
      `UPDATE newsletter_subscribers SET status = 'confirmed', confirmed_at = now(), confirm_token = NULL, token_expires_at = NULL, unsubscribed_at = NULL
       WHERE confirm_token = $1 AND (token_expires_at IS NULL OR token_expires_at > now()) RETURNING email`, [token]);
    if (!r.rows[0]) return res.status(400).json({ error: 'This link has expired or has already been used' });
    welcome(r.rows[0].email);
    res.json({ message: 'Your subscription is confirmed. Thank you!' });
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
