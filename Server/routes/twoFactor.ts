import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { passwordMatches } from '../lib/auth';
import { checkSecondFactor } from '../lib/secondFactor';
import { hashRecovery, matchStep, newRecoveryCodes, newSecret, openSecret, otpauthUrl, sealSecret } from '../lib/totp';
import { storeName } from '../lib/store';
import { keyedLimiter } from '../middleware/rateLimit';

/** Two-step sign-in with an authenticator app. Mounted behind requireUser. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };
const str = (max = 200) => ({ in: ['body' as const], isString: true as const, isLength: { options: { min: 1, max } } });
// Passwords and codes are guessable, so everything here is limited per account.
const limiter = keyedLimiter(10, 15 * 60, req => (req.userId ? `2fa:${req.userId}` : undefined), 'Too many attempts. Please try again later.');
router.use(limiter);

const passwordOk = async (userid: number, password: string) => {
  const u = (await client.query(`SELECT password FROM users WHERE userid = $1`, [userid])).rows[0];
  return !!u && passwordMatches(password, u.password);
};

router.get('/', async (req: Request, res: Response) => {
  try {
    const u = (await client.query(`SELECT totp_enabled_at, COALESCE(array_length(totp_recovery, 1), 0) AS left FROM users WHERE userid = $1`, [req.userId])).rows[0];
    res.json({ enabled: !!u?.totp_enabled_at, recoveryCodesLeft: u?.left ?? 0 });
  } catch (err) { fail(res, err); }
});

// Step 1: after the password, hand out a fresh secret to put into the app. Nothing changes until the first code is proven.
router.post('/setup', checkSchema({ password: str() }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const me = (await client.query(`SELECT email, totp_enabled_at FROM users WHERE userid = $1`, [req.userId])).rows[0];
    if (me.totp_enabled_at) return res.status(409).json({ error: 'Two-step sign-in is already on.' });
    if (!(await passwordOk(req.userId as number, matchedData(req).password))) return res.status(403).json({ error: 'That password is not right.' });
    const secret = newSecret();
    await client.query(`UPDATE users SET totp_pending = $2 WHERE userid = $1`, [req.userId, sealSecret(secret)]);
    res.json({ secret, otpauth: otpauthUrl(secret, me.email, storeName()) });
  } catch (err) { fail(res, err); }
});

// Step 2: the first code from the app turns it on and shows the recovery codes, once.
router.post('/enable', checkSchema({ code: str(10) }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const u = (await client.query(`SELECT totp_pending, totp_enabled_at FROM users WHERE userid = $1`, [req.userId])).rows[0];
    if (u.totp_enabled_at) return res.status(409).json({ error: 'Two-step sign-in is already on.' });
    if (!u.totp_pending) return res.status(400).json({ error: 'Start the setup again.' });
    const step = matchStep(openSecret(u.totp_pending), matchedData(req).code.trim());
    if (step === null) return res.status(400).json({ error: 'That code is not right. Check the app and try the new one it shows.' });
    const codes = newRecoveryCodes();
    await client.query(`UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled_at = now(), totp_last_step = $2, totp_recovery = $3 WHERE userid = $1`, [req.userId, step, hashRecovery(codes)]);
    res.status(201).json({ recoveryCodes: codes });
  } catch (err) { fail(res, err); }
});

router.post('/disable', checkSchema({ password: str(), code: str(20) }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if (!(await passwordOk(req.userId as number, d.password))) return res.status(403).json({ error: 'That password is not right.' });
    if (!(await checkSecondFactor(req.userId as number, d.code))) return res.status(403).json({ error: 'That code is not right.' });
    await client.query(`UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = NULL WHERE userid = $1`, [req.userId]);
    res.json({ enabled: false });
  } catch (err) { fail(res, err); }
});

router.post('/recovery-codes', checkSchema({ password: str(), code: str(20) }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if (!(await passwordOk(req.userId as number, d.password))) return res.status(403).json({ error: 'That password is not right.' });
    if (!(await checkSecondFactor(req.userId as number, d.code))) return res.status(403).json({ error: 'That code is not right.' });
    const codes = newRecoveryCodes();
    await client.query(`UPDATE users SET totp_recovery = $2 WHERE userid = $1`, [req.userId, hashRecovery(codes)]);
    res.status(201).json({ recoveryCodes: codes });
  } catch (err) { fail(res, err); }
});

export default router;
