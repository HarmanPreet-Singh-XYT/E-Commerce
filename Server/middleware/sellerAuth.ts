import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';

declare module 'express-serve-static-core' {
  interface Request {
    sellerId?: number;
    sellerStatus?: string;
    /** True when the caller works for the shop rather than owning it. */
    sellerIsStaff?: boolean;
    sellerStaffId?: number;
    sellerPermissions?: Record<string, boolean> | null;
    /** The shop's subscription status, when it has one. */
    sellerSubscriptionStatus?: string | null;
  }
}

/** Attaches the caller's seller profile (any status), or the seller they work for as staff. Runs after requireUser. */
export const requireSellerProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const own = (await client.query(
      `SELECT s.seller_id, s.status, (SELECT status FROM seller_subscriptions x WHERE x.seller_id = s.seller_id) AS subscription_status
       FROM sellers s WHERE s.userid = $1`, [req.userId])).rows[0];
    if (own) {
      req.sellerId = own.seller_id;
      req.sellerStatus = own.status;
      req.sellerSubscriptionStatus = own.subscription_status ?? null;
      req.sellerIsStaff = false;
      return next();
    }
    const staff = (await client.query(
      `SELECT ss.staffid, ss.seller_id, ss.permissions, s.status,
              (SELECT status FROM seller_subscriptions x WHERE x.seller_id = s.seller_id) AS subscription_status
       FROM seller_staff ss JOIN sellers s ON s.seller_id = ss.seller_id
       WHERE ss.userid = $1 AND ss.active`, [req.userId])).rows[0];
    if (!staff) return res.status(404).json({ error: 'You do not have a seller account yet.', code: 'NOT_A_SELLER' });
    req.sellerId = staff.seller_id;
    req.sellerStatus = staff.status;
    req.sellerIsStaff = true;
    req.sellerStaffId = staff.staffid;
    req.sellerPermissions = (staff.permissions ?? {}) as Record<string, boolean>;
    req.sellerSubscriptionStatus = staff.subscription_status ?? null;
    // "Last active" is best effort and written at most every 5 minutes.
    void client.query(
      `UPDATE seller_staff SET last_seen_at = now() WHERE staffid = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')`,
      [staff.staffid]).catch(() => {});
    // Who on the team changed something: one line per successful write, without touching every route.
    res.on('finish', () => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || res.statusCode >= 400) return;
      const detail = `${req.baseUrl ?? ''}${req.path ?? ''}`.replace(/\/\d+/g, '/:id').slice(0, 255);
      const action = `${req.method} ${(req.path ?? '/').split('/').filter(Boolean)[0] ?? 'shop'}`.slice(0, 60);
      void client.query(
        `INSERT INTO seller_activity (seller_id, staffid, userid, action, detail) VALUES ($1,$2,$3,$4,$5)`,
        [staff.seller_id, staff.staffid, req.userId, action, detail]).catch(() => {});
    });
    next();
  } catch (err) { next(err); }
};

/** Pending or rejected applicants only see their application; approved and suspended sellers can work with existing orders and earnings. */
export const requireActiveSeller = (req: Request, res: Response, next: NextFunction) => {
  if (['approved', 'suspended', 'closed'].includes(req.sellerStatus as string)) return next();
  res.status(403).json({ error: req.sellerStatus === 'pending' ? 'Your application is still being reviewed.' : 'Your application was not approved.', code: 'SELLER_NOT_ACTIVE', status: req.sellerStatus });
};
