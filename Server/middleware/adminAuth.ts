import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';
import { tokenFrom, verifyToken } from '../lib/auth';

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
  ['PATCH', /^\/orders\/\d+\/(status|tracking)$/],
  ['POST', /^\/orders\/\d+\/notes$/],
  ['PATCH', /^\/returns\/\d+$/],
  ['PATCH', /^\/messages\/\d+$/],
  ['POST', /^\/conversations\/\d+\/(reply|close)$/],
  ['POST', /^\/customers\/\d+\/resend-verification$/],
];
export const supportMay = (method: string, path: string): boolean => SUPPORT_ALLOWED.some(([m, re]) => m === (method === 'HEAD' ? 'GET' : method) && re.test(path));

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
    } else if (who.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    req.adminRole = who.role === 'support' ? 'support' : 'admin';
    req.adminId = who.userId;
    req.userId = who.userId;
    next();
  } catch (err) {
    next(err);
  }
};

/** Records every state-changing admin request (who, what, outcome) for after-the-fact accountability. */
export const auditAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  res.on('finish', () => {
    client.query(
      `INSERT INTO admin_audit_log (admin_id, method, path, status, body, ip) VALUES ($1,$2,$3,$4,$5,$6)`,
      [req.adminId ?? null, req.method, req.baseUrl + req.path, res.statusCode, JSON.stringify(req.body ?? {}), req.ip ?? null],
    ).catch(err => console.error('admin audit write failed', err));
  });
  next();
};

export default requireAdmin;
