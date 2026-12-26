import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { confirmEmail, deleteAccount, exportAccount, issueEmailVerification, sendDeletionCode } from '../lib/account';
import { toHttp } from '../lib/errors';
import { client } from '../data/DB';
import { keyedLimiter } from '../middleware/rateLimit';

const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

const resendLimiter = keyedLimiter(3, 60 * 60, req => (req.userId ? `verify:${req.userId}` : undefined), 'Too many requests. Please try again later.');
const deleteLimiter = keyedLimiter(5, 60 * 60, req => (req.userId ? `delete:${req.userId}` : undefined), 'Too many attempts. Please try again later.');

// Public: the emailed link lands here. The token is the credential, and wrong guesses are limited by its entropy (256 bits).
router.post('/user/verify-email', checkSchema({ token: { in: ['body'], isString: true, isLength: { options: { min: 20, max: 200 } } } }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Invalid or expired link' });
  try {
    if (!(await confirmEmail(matchedData(req).token))) return res.status(400).json({ error: 'Invalid or expired link' });
    res.status(200).json({ message: 'Email confirmed' });
  } catch (err) { fail(res, err); }
});

// Public: for someone who signed up but cannot sign in until they confirm. Always answers the same, so it reveals nothing.
const normaliseEmail = (req: Request): string => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
const confirmationLimiter = keyedLimiter(3, 60 * 60, req => { const e = normaliseEmail(req); return e ? `confirm:${e}` : undefined; }, 'Too many requests. Please try again later.');
router.post('/user/resend-confirmation', confirmationLimiter, async (req: Request, res: Response) => {
  try {
    const email = normaliseEmail(req);
    if (email) {
      const u = (await client.query(`SELECT userid FROM users WHERE lower(email) = lower($1) AND email_verified_at IS NULL AND deleted_at IS NULL`, [email])).rows[0];
      if (u) void issueEmailVerification(u.userid).catch(err => console.error('verification email failed', err));
    }
    res.status(200).json({ message: 'If that address needs confirming, we have sent a new link.' });
  } catch (err) { fail(res, err); }
});

router.post('/user/resend-verification', resendLimiter, async (req: Request, res: Response) => {
  try {
    await issueEmailVerification(req.userId as number);
    // Same answer whether or not there was anything to send.
    res.status(200).json({ message: 'If your email is not yet confirmed, we have sent a new link.' });
  } catch (err) { fail(res, err); }
});

// "Download my data".
router.post('/user/export', async (req: Request, res: Response) => {
  try {
    res.status(200).set({
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="my-data.json"',
      'Cache-Control': 'private, no-store',
    }).send(JSON.stringify(await exportAccount(req.userId as number), null, 2));
  } catch (err) { fail(res, err); }
});

// Signs out everywhere: the copied/browser token is revoked by bumping its version.
router.post('/user/logout', async (req: Request, res: Response) => {
  try {
    await client.query(`UPDATE users SET token_version = token_version + 1 WHERE userid = $1`, [req.userId]);
    res.status(200).json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/user/delete-account/code', deleteLimiter, async (req: Request, res: Response) => {
  try {
    await sendDeletionCode(req.userId as number);
    res.status(200).json({ message: 'We emailed you a code.' });
  } catch (err) { fail(res, err); }
});

router.post('/user/delete-account', deleteLimiter, checkSchema({
  password: { in: ['body'], optional: true, isString: true, notEmpty: true, isLength: { options: { max: 128 } } },
  otp: { in: ['body'], optional: true, isString: true, isLength: { options: { min: 6, max: 6 } } },
  code: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 20 } } },
}), async (req: Request, res: Response) => {
  const d = matchedData(req);
  if (!validationResult(req).isEmpty() || (!d.password && !d.otp)) return res.status(400).json({ error: 'Password is required' });
  try {
    await deleteAccount(req.userId as number, { password: d.password, otp: d.otp, code: d.code });
    res.status(200).json({ message: 'Account deleted' });
  } catch (err) { fail(res, err); }
});

export default router;
