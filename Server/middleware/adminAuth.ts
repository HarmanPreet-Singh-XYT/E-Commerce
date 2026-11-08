import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';
import { tokenFrom, verifyToken } from '../lib/auth';

declare module 'express-serve-static-core' {
  interface Request {
    adminId?: number;
  }
}

/**
 * Requires a valid session AND role = 'admin' in the database. The role is
 * read fresh on every request, never from the token, so revoking admin takes
 * effect immediately.
 */
const requireAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const who = await verifyToken(tokenFrom(req));
    if (!who) return res.status(401).json({ error: 'Unauthorized' });
    if (who.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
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
