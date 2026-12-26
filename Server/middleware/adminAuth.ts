import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';
import { tokenFrom, verifyToken } from '../lib/auth';
import { clientIp } from './rateLimit';

declare module 'express-serve-static-core' {
  interface Request {
    adminId?: number;
    /** 'admin' (everything) or 'support' (the customer-care subset below). */
    adminRole?: 'admin' | 'support';
  }
}

/**
 * What a 'support' account may do in the admin area: look at orders, customers, returns, messages, reviews and seller
 * conversations, and handle them (status and tracking, notes, return decisions, replies). Money, catalogue, content,
 * sellers, settings and accounts stay with admins.
 */
const SUPPORT_ALLOWED: [string, RegExp][] = [
  ['GET', /^\/(me|stats|orders|customers|returns|messages|conversations|reviews)(\/\d+)?$/],
  ['GET', /^\/orders\/\d+\/invoice\/(online|pos|sticker)$/],
  ['GET', /^\/consignments\/\d+\/label$/],
  ['GET', /^\/pos(\/.*)?$/],
  ['POST', /^\/pos\/sale$/],
  ['PATCH', /^\/orders\/\d+\/(status|tracking)$/],
  ['POST', /^\/orders\/\d+\/notes$/],
  ['PATCH', /^\/returns\/\d+$/],
  ['PATCH', /^\/messages\/\d+$/],
  ['POST', /^\/conversations\/\d+\/(reply|close)$/],
  ['POST', /^\/customers\/\d+\/resend-verification$/],
];
export const supportMay = (method: string, path: string): boolean => SUPPORT_ALLOWED.some(([m, re]) => m === (method === 'HEAD' ? 'GET' : method) && re.test(path));

/** Which staff permission governs an admin path, or null when none does. */
const staffSection = (path: string): string | null => {
  if (path.startsWith('/orders')) return 'orders';
  if (path.startsWith('/customers')) return 'customers';
  if (path.startsWith('/returns')) return 'returns';
  if (path.startsWith('/messages') || path.startsWith('/conversations')) return 'messages';
  if (path.startsWith('/reviews')) return 'reviews';
  return null;
};

/**
 * Requires a valid session AND role = 'admin' in the database. The role is
 * read fresh on every request, never from the token, so revoking admin takes
 * effect immediately.
 */
const requireAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const who = await verifyToken(tokenFrom(req));
    if (!who) return res.status(401).json({ error: 'Unauthorized' });
    if (who.role === 'support') {
      if (!supportMay(req.method, req.path)) return res.status(403).json({ error: 'Your support account cannot do this. Ask an admin.', code: 'SUPPORT_ONLY' });
      // Money stays with admins: support can move an order forward or handle a return,
      // but cancelling a paid order or refunding a return triggers real refunds.
      if (req.method === 'PATCH' && /^\/orders\/\d+\/status$/.test(req.path) && req.body?.status === 'Cancelled') {
        return res.status(403).json({ error: 'Only an admin can cancel an order.', code: 'SUPPORT_ONLY' });
      }
      if (req.method === 'PATCH' && /^\/returns\/\d+$/.test(req.path) && req.body?.status === 'Refunded') {
        return res.status(403).json({ error: 'Only an admin can refund a return.', code: 'SUPPORT_ONLY' });
      }
      // A staff member can be paused, or limited to some sections.
      const staff = (await client.query(`SELECT active, permissions FROM staff_members WHERE userid = $1`, [who.userId])).rows[0];
      if (staff && staff.active === false) return res.status(403).json({ error: 'Your staff access has been paused.', code: 'STAFF_DISABLED' });
      const section = staffSection(req.path);
      if (staff?.permissions && section && staff.permissions[section] === false) {
        return res.status(403).json({ error: `Your staff permissions do not include ${section}. Ask an admin.`, code: 'STAFF_SECTION' });
      }
    } else if (who.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    req.adminRole = who.role === 'support' ? 'support' : 'admin';
    req.adminId = who.userId;
    req.userId = who.userId;
    next();
  } catch (err) {
    next(err);
  }
};

const SENSITIVE_KEY = /pass|token|secret|code|otp|payout|iban|account_?number|card|authorization|api_?key|email|phone|mobile|contact/i;
/** A copy of a request body that is safe to keep: secret-looking fields blanked, long text cut short. */
export const redactBody = (value: unknown, depth = 0): unknown => {
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return '[binary upload]';
  if (depth > 4) return '[nested]';
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redactBody(v, depth + 1));
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? '[redacted]' : redactBody(v, depth + 1)]));
};

/** Records every state-changing admin request (who, what, outcome) for after-the-fact accountability. */
export const auditAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  res.on('finish', () => {
    client.query(
      `INSERT INTO admin_audit_log (admin_id, method, path, status, body, ip) VALUES ($1,$2,$3,$4,$5,$6)`,
      [req.adminId ?? null, req.method, req.baseUrl + req.path, res.statusCode, JSON.stringify(redactBody(req.body ?? {})), clientIp(req)],
    ).catch(err => console.error('admin audit write failed', err));
  });
  next();
};

export default requireAdmin;
