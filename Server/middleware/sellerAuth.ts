import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';

declare module 'express-serve-static-core' {
  interface Request {
    sellerId?: number;
    sellerStatus?: string;
  }
}

/** Attaches the caller's seller profile (any status). Answers 404 when the account never applied. Runs after requireUser. */
export const requireSellerProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const s = (await client.query(`SELECT seller_id, status FROM sellers WHERE userid = $1`, [req.userId])).rows[0];
    if (!s) return res.status(404).json({ error: 'You do not have a seller account yet.', code: 'NOT_A_SELLER' });
    req.sellerId = s.seller_id;
    req.sellerStatus = s.status;
    next();
  } catch (err) { next(err); }
};

/** Pending or rejected applicants only see their application; approved and suspended sellers can work with existing orders and earnings. */
export const requireActiveSeller = (req: Request, res: Response, next: NextFunction) => {
  if (['approved', 'suspended', 'closed'].includes(req.sellerStatus as string)) return next();
  res.status(403).json({ error: req.sellerStatus === 'pending' ? 'Your application is still being reviewed.' : 'Your application was not approved.', code: 'SELLER_NOT_ACTIVE', status: req.sellerStatus });
};
