import { NextFunction, Request, Response } from 'express';

export const SELLER_SECTIONS = ['profile', 'products', 'orders', 'returns', 'messages', 'coupons', 'reports', 'earnings'] as const;
export type SellerSection = typeof SELLER_SECTIONS[number];

/** The shop owner can do everything; a staff member only the sections their permission map marks true. */
export const requireSellerPermission = (section: SellerSection) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.sellerIsStaff) return next();
  if ((req.sellerPermissions ?? {})[section] === true) return next();
  res.status(403).json({ error: `Your staff permissions do not include ${section}. Ask the shop owner.`, code: 'SELLER_PERMISSION' });
};

export const requireSellerOwner = (req: Request, res: Response, next: NextFunction) => {
  if (req.sellerIsStaff) return res.status(403).json({ error: 'Only the shop owner can do this.', code: 'SELLER_OWNER_ONLY' });
  next();
};

/** A past-due or cancelled subscription can still read and ship, but cannot create or change things. */
export const requireSellerSubscription = (req: Request, res: Response, next: NextFunction) => {
  if (['past_due', 'cancelled'].includes(String(req.sellerSubscriptionStatus ?? ''))) {
    return res.status(402).json({ error: 'Your seller plan is not active. Update your plan to continue.', code: 'SUBSCRIPTION_INACTIVE' });
  }
  next();
};
