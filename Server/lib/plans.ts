import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { CheckoutError } from './errors';

type Db = Pool | PoolClient;

export interface SellerPlan {
  planid: number | null;
  name: string | null;
  monthlyFee: number;
  commissionPercent: number | null;
  productLimit: number | null;
  staffLimit: number | null;
  status: string;
  trialEnds: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

/** The seller's current plan, or a commission-only default when they have no subscription. */
export const planForSeller = async (sellerId: number, db: Db = client): Promise<SellerPlan> => {
  const r = (await db.query(
    `SELECT vp.planid, vp.name, vp.monthly_fee, vp.commission_percent, vp.product_limit, vp.staff_limit,
            COALESCE(ss.status, 'active') AS status,
            to_char(ss.trial_ends, 'YYYY-MM-DD') AS trial_ends,
            to_char(ss.current_period_end, 'YYYY-MM-DD') AS current_period_end,
            COALESCE(ss.cancel_at_period_end, false) AS cancel_at_period_end
     FROM sellers s
     LEFT JOIN seller_subscriptions ss ON ss.seller_id = s.seller_id AND ss.status IN ('trial','active','past_due')
     LEFT JOIN vendor_plans vp ON vp.planid = ss.planid AND vp.active
     WHERE s.seller_id = $1`, [sellerId])).rows[0];
  if (!r) return { planid: null, name: null, monthlyFee: 0, commissionPercent: null, productLimit: null, staffLimit: null, status: 'active', trialEnds: null, currentPeriodEnd: null, cancelAtPeriodEnd: false };
  return {
    planid: r.planid ?? null, name: r.name ?? null, monthlyFee: Number(r.monthly_fee ?? 0),
    commissionPercent: r.commission_percent === null || r.commission_percent === undefined ? null : Number(r.commission_percent),
    productLimit: r.product_limit === null ? null : Number(r.product_limit),
    staffLimit: r.staff_limit === null ? null : Number(r.staff_limit),
    status: r.status, trialEnds: r.trial_ends ?? null, currentPeriodEnd: r.current_period_end ?? null,
    cancelAtPeriodEnd: !!r.cancel_at_period_end,
  };
};

/** Live products a seller has. */
export const sellerProductCount = async (sellerId: number, db: Db = client): Promise<number> =>
  Number((await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE seller_id = $1 AND archived_at IS NULL`, [sellerId])).rows[0].n);

/** Refuses a plan a shop has already outgrown (more live products or active staff than the plan allows). */
export const assertPlanCapacity = async (sellerId: number, planid: number, db: Db = client): Promise<void> => {
  const plan = (await db.query(`SELECT name, product_limit, staff_limit FROM vendor_plans WHERE planid = $1`, [planid])).rows[0];
  if (!plan) throw new CheckoutError('NOT_FOUND', 'Plan not found');
  const products = await sellerProductCount(sellerId, db);
  if (plan.product_limit !== null && products > Number(plan.product_limit)) {
    throw new CheckoutError('INVALID_STATE', `${plan.name} allows ${plan.product_limit} products; this shop has ${products}. Remove some products first.`);
  }
  const staff = Number((await db.query(`SELECT COUNT(*)::int AS n FROM seller_staff WHERE seller_id = $1 AND active`, [sellerId])).rows[0].n);
  if (plan.staff_limit !== null && staff > Number(plan.staff_limit)) {
    throw new CheckoutError('INVALID_STATE', `${plan.name} allows ${plan.staff_limit} staff; this shop has ${staff}. Remove some first.`);
  }
};

/** Throws when the seller's plan has no room for another product. */
export const assertProductRoom = async (sellerId: number, db: Db = client): Promise<void> => {
  const plan = await planForSeller(sellerId, db);
  if (plan.productLimit === null) return;
  const count = await sellerProductCount(sellerId, db);
  if (count >= plan.productLimit) {
    throw new CheckoutError('INVALID_STATE', `Your plan allows ${plan.productLimit} products. Upgrade your plan to add more.`);
  }
};
