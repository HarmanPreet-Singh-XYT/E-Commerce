import { NextFunction, Request, Response } from 'express';
import { client } from '../data/DB';

export const CAPABILITIES = ['catalog', 'orders', 'discounts', 'pos', 'storefront', 'staff', 'inbox', 'payouts', 'boosts', 'analytics', 'ai_studio'] as const;
export type Capability = typeof CAPABILITIES[number];

/** Capabilities that have a dashboard feature today. The rest are reserved for later phases. */
export const AVAILABLE_CAPABILITIES = ['catalog', 'orders', 'discounts', 'storefront', 'staff', 'inbox', 'payouts', 'analytics', 'boosts', 'ai_studio'] as const;
export const isCapabilityAvailable = (capability: string): boolean => (AVAILABLE_CAPABILITIES as readonly string[]).includes(capability);

/** A capability is on unless a seller has an explicit override turning it off. */
export const capabilityEnabled = async (sellerId: number, capability: string): Promise<boolean> => {
  const r = (await client.query(`SELECT enabled FROM seller_capability_overrides WHERE seller_id = $1 AND capability = $2`, [sellerId, capability])).rows[0];
  return r ? r.enabled !== false : true;
};

export const requireCapability = (capability: Capability) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.sellerId) return res.status(401).json({ error: 'Unauthorized' });
    if (await capabilityEnabled(req.sellerId, capability)) return next();
    res.status(403).json({ error: 'This part of the seller dashboard is not enabled for your shop. Request access.', code: 'CAPABILITY_DISABLED', capability });
  } catch (err) { next(err); }
};
