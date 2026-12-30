import { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { client } from '../data/DB';

declare module 'express-serve-static-core' {
  interface Request {
    userId?: number;
    userRole?: string;
  }
}

const secret = () => process.env.JWT_ENCRYPTION_KEY as string;

/** Issues a session token bound to the user's current token_version. */
export const issueToken = async (rawUserID: number | string, expiresIn: string | number = '7d'): Promise<string> => {
  const userID = Number(rawUserID);
  const { rows } = await client.query(`SELECT token_version FROM users WHERE userid = $1`, [userID]);
  return jwt.sign({ userID, tv: rows[0]?.token_version ?? 0 }, secret(), { expiresIn } as jwt.SignOptions);
};

export const tokenFrom = (req: Request): string | undefined => {
  const h = req.headers['x-user-token'];
  if (typeof h === 'string' && h) return h;
  const bearer = req.headers['authorization'];
  return typeof bearer === 'string' && bearer.startsWith('Bearer ') ? bearer.slice(7) : undefined;
};

/**
 * The only place session tokens are verified. Besides the signature and
 * expiry it checks the user still exists and that the token predates no
 * password change (token_version), so resets really log everyone out.
 */
export const verifyToken = async (token: string | undefined): Promise<{ userId: number; role: string } | null> => {
  if (!token) return null;
  let payload: { userID?: number; tv?: number };
  try {
    payload = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as typeof payload;
  } catch {
    return null;
  }
  if (!Number.isInteger(payload.userID)) return null;
  const { rows } = await client.query(`SELECT role, token_version, disabled_at, is_demo FROM users WHERE userid = $1`, [payload.userID]);
  if (!rows[0] || rows[0].disabled_at || (payload.tv ?? 0) !== rows[0].token_version) return null;
  // Turning demo mode off ends every demo session, so the account can never act as a real admin.
  if (rows[0].is_demo && process.env.DEMO_MODE !== 'true') return null;
  return { userId: payload.userID as number, role: rows[0].role };
};

/**
 * Authenticates the caller and pins every user id in the request to them.
 * The browser can never choose whose cart, addresses or orders are touched:
 * a body/param id that differs from the token's user is rejected, and a
 * missing one is filled in.
 */
export const requireUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const who = await verifyToken(tokenFrom(req));
    if (!who) return res.status(401).json({ error: 'Unauthorized' });
    req.userId = who.userId;
    req.userRole = who.role;

    const body = req.body && typeof req.body === 'object' ? req.body : undefined;
    if (body) {
      for (const key of ['userID', 'userid']) {
        if (body[key] !== undefined && String(body[key]) !== String(who.userId)) {
          return res.status(403).json({ error: 'Forbidden' });
        }
      }
      body.userID = who.userId;
      body.userid = who.userId;
    }
    if (req.params?.userID !== undefined && String(req.params.userID) !== String(who.userId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  } catch (err) {
    next(err);
  }
};

// ------------------------------------------------------------ order links

/**
 * A signed link to ONE order, for guests who have no account to sign in to.
 * `purpose` keeps it from ever being accepted as a session token (and vice versa).
 */
export const signTrackToken = (orderid: number): string =>
  jwt.sign({ oid: orderid, purpose: 'track' }, secret(), { expiresIn: '90d' });

export const verifyTrackToken = (token: string): number | null => {
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as { oid?: number; purpose?: string };
    return p.purpose === 'track' && Number.isInteger(p.oid) ? (p.oid as number) : null;
  } catch {
    return null;
  }
};

/** One-click "stop emailing me offers" link. Long-lived on purpose: people click old emails. */
export const signUnsubscribeToken = (userid: number): string =>
  jwt.sign({ uid: userid, purpose: 'unsubscribe' }, secret(), { expiresIn: '365d' });

/** The same for the newsletter list, which is keyed by email address (subscribers need no account). */
export const signNewsletterToken = (email: string): string =>
  jwt.sign({ email: email.toLowerCase(), purpose: 'newsletter' }, secret(), { expiresIn: '1825d' });

/** A signed link to accept or decline one quote offer, sent to the address on the quote. */
export const signQuoteToken = (quoteid: number): string =>
  jwt.sign({ qid: quoteid, purpose: 'quote' }, secret(), { expiresIn: '60d' });

export const verifyQuoteToken = (token: string): number | null => {
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as { qid?: number; purpose?: string };
    return p.purpose === 'quote' && Number.isInteger(p.qid) ? (p.qid as number) : null;
  } catch {
    return null;
  }
};

export const verifyNewsletterToken = (token: string): string | null => {
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as { email?: string; purpose?: string };
    return p.purpose === 'newsletter' && typeof p.email === 'string' ? p.email : null;
  } catch {
    return null;
  }
};

export const verifyUnsubscribeToken = (token: string): number | null => {
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as { uid?: number; purpose?: string };
    return p.purpose === 'unsubscribe' && Number.isInteger(p.uid) ? (p.uid as number) : null;
  } catch {
    return null;
  }
};

// Passwords used to be HTML-escaped before hashing (express-validator `escape`), so accounts created
// back then have the escaped form stored. Accept either, so nobody with a symbol in their password is locked out.
const legacyEscape = (s: string) => s
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/\//g, '&#x2F;').replace(/\\/g, '&#x5C;').replace(/`/g, '&#96;');

export const passwordMatches = async (plain: string, hash: string): Promise<boolean> => {
  if (await bcrypt.compare(plain, hash)) return true;
  const legacy = legacyEscape(plain);
  return legacy !== plain && bcrypt.compare(legacy, hash);
};

/** Proof that Google vouched for this email, good for finishing sign-up (phone + date of birth) within 15 minutes. */
export const signGoogleSignupToken = (email: string, name: string): string =>
  jwt.sign({ email, name, purpose: 'google-signup' }, secret(), { expiresIn: '15m' });

export const verifyGoogleSignupToken = (token: string): { email: string; name: string } | null => {
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'] }) as { email?: string; name?: string; purpose?: string };
    return p.purpose === 'google-signup' && typeof p.email === 'string' ? { email: p.email, name: p.name ?? '' } : null;
  } catch {
    return null;
  }
};
