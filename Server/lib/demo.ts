import { randomBytes, randomInt } from 'crypto';
import bcrypt from 'bcrypt';
import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';
import { tokenFrom, verifyToken } from './auth';
import { SELLER_SECTIONS } from './sellerPermissions';

/**
 * Demo mode (DEMO_MODE=true): anyone can sign in to one shared account that sees the whole admin area and seller
 * portal, but cannot change the store. It is enforced here, in front of every route, not by hiding buttons:
 * any request that is not a plain read is refused unless it is on the short list below. New routes are therefore
 * closed to the demo account until somebody adds them on purpose.
 */
export const demoMode = (): boolean => process.env.DEMO_MODE === 'true';

export const DEMO_EMAIL = 'demo-admin@demo.invalid'; // .invalid can never receive mail, so no one can reset its password
export const DEMO_MESSAGE = 'Demo mode: you can explore everything, but changes are not saved.';

/** Requests that are sent as writes but either only read, or only touch the demo account's own cart and wishlist. */
const ALLOWED: [string, RegExp][] = [
  ['POST', /^\/api\/user\/(session-check|cart-items|wishlist-items|addresses|coupons|all-data|orders)$/],
  ['POST', /^\/api\/user\/(returns\/list|orders\/timeline)$/],
  ['POST', /^\/api\/(coupon\/validate|coupon\/gift-card|checkout\/quote|analytics\/view|ai\/chat)$/],
  ['POST', /^\/api\/user\/(insert\/cartitem|insert\/wishlistitem|cart-quantity|cart\/merge|wishlist\/move-to-cart)$/],
  ['DELETE', /^\/api\/user\/delete\/(cartitem|wishlistitem)$/],
];

/** Reads that hand out whole files of customer details, which cannot be masked. */
const BLOCKED_READS = /^\/api\/(admin\/(export\/|orders\/\d+\/invoice\/|consignments\/\d+\/label)|seller\/report\.csv)/i;

/** Areas where the demo account sees other people's records. */
const MASKED_AREAS = /^\/api\/(admin|seller)(\/|$)/i;
const PRIVATE_KEY = /e-?mail|phone|mobile|contact_?number|card_?code|address_?line|^address$|street|postal|zip|(^|_)ip$|secret/i;
const EMAIL = /[^\s@<>"',;:()]+@[^\s@<>"',;:()]+\.[a-z]{2,}/gi;

/** A copy of a response with contact details, addresses and gift card codes hidden. */
export const maskPrivate = (value: unknown, key = ''): unknown => {
  if (typeof value === 'string') {
    if (!value) return value;
    if (PRIVATE_KEY.test(key)) return value.includes('@') ? 'hidden@demo.invalid' : '••••••';
    return value.replace(EMAIL, 'hidden@demo.invalid');
  }
  if (Array.isArray(value)) return value.map(v => maskPrivate(v, key));
  if (value === null || typeof value !== 'object') return value;
  const plain = typeof (value as { toJSON?: unknown }).toJSON === 'function' ? (value as { toJSON: () => unknown }).toJSON() : value;
  if (plain !== value) return maskPrivate(plain, key);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskPrivate(v, k)]));
};

const isDemoUser = async (userId: number): Promise<boolean> =>
  !!(await client.query(`SELECT 1 FROM users WHERE userid = $1 AND is_demo`, [userId])).rowCount;

export const demoGuard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!demoMode()) return next(); // demo sessions are rejected outright by verifyToken when the mode is off
    const who = await verifyToken(tokenFrom(req));
    if (!who || !(await isDemoUser(who.userId))) return next();

    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const path = req.path.replace(/\/+$/, '');
    const refused = method === 'GET' ? BLOCKED_READS.test(path) : method !== 'OPTIONS' && !ALLOWED.some(([m, re]) => m === method && re.test(path));
    if (refused) return res.status(403).json({ error: DEMO_MESSAGE, message: DEMO_MESSAGE, code: 'DEMO_READ_ONLY' });

    if (MASKED_AREAS.test(path)) {
      const json = res.json.bind(res);
      res.json = (body: unknown) => json(maskPrivate(body));
    }
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Creates (or repairs) the shared demo account at start-up. Its password is random and thrown away: the only way in is
 * the demo sign-in button. It is also made a team member of one approved shop so the seller portal can be toured.
 */
export const ensureDemoAccount = async (): Promise<number | null> => {
  if (!demoMode()) return null;
  const hash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  // Anyone could have signed up with this address before the mode was switched on: take the account back completely.
  const userid = (await client.query(
    `INSERT INTO users (userid, username, email, password, mobile_number, dob, role, is_demo, email_verified_at, promotional)
     VALUES ($1, 'Demo Admin', $2, $3, 'demo-account', '1990-01-01', 'admin', true, now(), false)
     ON CONFLICT (email) DO UPDATE SET username = 'Demo Admin', password = EXCLUDED.password, role = 'admin', is_demo = true,
       signup_unconfirmed = false, totp_secret = NULL, totp_enabled_at = NULL,
       token_version = users.token_version + CASE WHEN users.is_demo THEN 0 ELSE 1 END
     RETURNING userid`,
    [randomInt(1, 2147483647), DEMO_EMAIL, hash])).rows[0].userid as number;
  await client.query(
    `INSERT INTO seller_staff (seller_id, userid, position, permissions)
     SELECT seller_id, $1, 'Demo visitor', $2::jsonb FROM sellers WHERE status = 'approved' ORDER BY seller_id LIMIT 1
     ON CONFLICT (userid) DO UPDATE SET permissions = EXCLUDED.permissions`,
    [userid, JSON.stringify(Object.fromEntries(SELLER_SECTIONS.map(section => [section, true])))]);
  return userid;
};
