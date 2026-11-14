import { Pool, PoolClient } from 'pg';
import { CheckoutError } from './errors';
import { fromCents, toCents } from './pricing';

type Db = Pool | PoolClient;

export interface AppliedCoupon {
  couponid: number;
  code: string;
  discount: number;
  freeShipping: boolean;
  /** Set when a seller made the coupon: it applies to (and is paid for by) that seller's items only. */
  sellerId?: number;
  /** Shown next to the code in the shop (for example "Flash sale"). */
  label?: string | null;
}

/**
 * Checks a coupon against a cart subtotal for one user and returns the
 * discount it would give. Does not consume it; see redeemCoupon.
 */
export const validateCoupon = async (db: Db, userid: number, rawCode: string, subtotal: number, bySeller?: Map<number, number>): Promise<AppliedCoupon> => {
  const code = rawCode.trim().toUpperCase();
  const fail = (msg: string) => new CheckoutError('COUPON_INVALID', msg);

  const { rows } = await db.query(`SELECT * FROM coupons WHERE code = $1`, [code]);
  const c = rows[0];
  if (!c || !c.active) throw fail('Coupon not found');

  // A seller's coupon works on that seller's items only: the minimum and the percentage are judged on them.
  let base = subtotal;
  if (c.seller_id) {
    const seller = (await db.query(`SELECT status FROM sellers WHERE seller_id = $1`, [c.seller_id])).rows[0];
    if (seller?.status !== 'approved') throw fail('Coupon not found');
    base = bySeller?.get(c.seller_id) ?? 0;
    if (base <= 0) throw fail('This coupon is for another seller’s products. Add one of their items to use it.');
  }

  const now = Date.now();
  if (c.validfrom && new Date(c.validfrom).getTime() > now) throw fail('Coupon is not valid yet');
  if (c.validuntil && new Date(c.validuntil).getTime() < now) throw fail('Coupon has expired');
  if (c.minpurchaseamount && base < Number(c.minpurchaseamount)) {
    throw fail(`Minimum purchase of ${Number(c.minpurchaseamount).toFixed(2)} required`);
  }
  if (c.usage_limit !== null && c.used_count >= c.usage_limit) throw fail('Coupon usage limit reached');

  const uc = await db.query(`SELECT usedat FROM usercoupons WHERE userid = $1 AND couponid = $2`, [userid, c.couponid]);
  if (uc.rows[0]?.usedat) throw fail('Coupon already used');
  if (!c.is_public && uc.rows.length === 0) throw fail('Coupon not found');

  // Percentage, a fixed amount, or free shipping. The old free_shipping flag still counts for legacy rows.
  const type = (c.discounttype as string) || (c.free_shipping ? 'free_shipping' : 'percentage');
  let discountCents = 0;
  if (type === 'fixed') discountCents = toCents(Number(c.discountamount ?? 0));
  else if (type === 'percentage') discountCents = Math.round((toCents(base) * Number(c.discountpercentage || 0)) / 100);
  if (c.maxdiscountamount) discountCents = Math.min(discountCents, toCents(c.maxdiscountamount));
  discountCents = Math.min(discountCents, toCents(base));

  return {
    couponid: c.couponid, code: c.code, discount: fromCents(discountCents),
    freeShipping: type === 'free_shipping' || !!c.free_shipping,
    label: c.label ?? null,
    ...(c.seller_id ? { sellerId: c.seller_id as number } : {}),
  };
};

/**
 * Consumes a coupon inside the caller's transaction. Both guards are atomic
 * UPDATEs, so two concurrent checkouts cannot both spend the last use.
 */
export const redeemCoupon = async (conn: PoolClient, userid: number, couponid: number): Promise<void> => {
  const bump = await conn.query(
    `UPDATE coupons SET used_count = used_count + 1
     WHERE couponid = $1 AND active AND (usage_limit IS NULL OR used_count < usage_limit)`,
    [couponid],
  );
  if (bump.rowCount === 0) throw new CheckoutError('COUPON_INVALID', 'Coupon usage limit reached');

  const mark = await conn.query(
    `INSERT INTO usercoupons (userid, couponid, usedat) VALUES ($1, $2, CURRENT_TIMESTAMP)
     ON CONFLICT (userid, couponid) DO UPDATE SET usedat = CURRENT_TIMESTAMP
       WHERE usercoupons.usedat IS NULL
     RETURNING usercouponid`,
    [userid, couponid],
  );
  if (mark.rowCount === 0) throw new CheckoutError('COUPON_INVALID', 'Coupon already used');
};

/** Gives a coupon back (cancelled/failed order) so the customer can use it again. */
export const releaseCoupon = async (conn: PoolClient, userid: number, code: string): Promise<void> => {
  const c = await conn.query(`SELECT couponid FROM coupons WHERE code = $1`, [code]);
  if (!c.rows[0]) return;
  const r = await conn.query(
    `UPDATE usercoupons SET usedat = NULL WHERE userid = $1 AND couponid = $2 AND usedat IS NOT NULL`,
    [userid, c.rows[0].couponid],
  );
  if (r.rowCount) await conn.query(`UPDATE coupons SET used_count = GREATEST(used_count - 1, 0) WHERE couponid = $1`, [c.rows[0].couponid]);
};
