import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';

/**
 * Cheap bot protection for the public forms (sign-up, contact, seller application), with no third-party service:
 *  - a hidden "hp_extra" field no person fills in, and
 *  - a signed token issued when the form was shown, which must be at least a couple of seconds old (people take longer to
 *    type than scripts do) and no older than two hours.
 * BOT_PROTECTION=off switches it off; BOT_MIN_SECONDS changes the minimum age (default 2).
 */
const secret = () => process.env.JWT_ENCRYPTION_KEY ?? '';
const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const sign = (payload: string) => createHmac('sha256', `form:${secret()}`).update(payload).digest('base64url');

export const issueFormToken = (now = Date.now()): string => {
  const body = `${now}.${randomBytes(8).toString('base64url')}`;
  return `${body}.${sign(body)}`;
};

export const botGuardOn = (): boolean => (process.env.BOT_PROTECTION ?? 'on').toLowerCase() !== 'off';
const minAgeMs = () => { const n = Number(process.env.BOT_MIN_SECONDS); return (Number.isFinite(n) && n >= 0 ? n : 2) * 1000; };

export type FormVerdict = 'ok' | 'trap' | 'invalid';
export const judgeForm = (body: Record<string, unknown> | undefined, now = Date.now()): FormVerdict => {
  if (!botGuardOn()) return 'ok';
  if (typeof body?.hp_extra === 'string' && body.hp_extra.trim() !== '') return 'trap';
  const token = typeof body?.form_token === 'string' ? body.form_token : '';
  const [ts, nonce, mac] = token.split('.');
  if (!ts || !nonce || !mac) return 'invalid';
  const expected = sign(`${ts}.${nonce}`);
  if (mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return 'invalid';
  const age = now - Number(ts);
  return Number.isFinite(age) && age >= minAgeMs() && age <= MAX_AGE_MS ? 'ok' : 'invalid';
};

/** Put in front of a public form's POST route. A filled trap gets a plain success reply and nothing is saved. */
export const botGuard = (req: Request, res: Response, next: NextFunction) => {
  const verdict = judgeForm(req.body);
  if (verdict === 'ok') return next();
  if (verdict === 'trap') return res.status(200).json({ message: 'Thanks.' });
  res.status(400).json({ error: 'Please reload the page and try again.', code: 'FORM_EXPIRED' });
};
