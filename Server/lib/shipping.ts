import { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export interface ShippingRule {
  rate: number;
  /** Subtotal (after discounts) at or above which shipping is free. Infinity = never. */
  freeOver: number;
}

/**
 * Finds the shipping rule for where this customer's default address is.
 * A row for their country wins over the '*' default row; with neither, the
 * caller falls back to the SHIPPING_FLAT / FREE_SHIPPING_THRESHOLD settings.
 */
export const shippingRuleFor = async (db: Db, userid: number): Promise<ShippingRule | undefined> => {
  const addr = await db.query(`SELECT country FROM addresses WHERE userid = $1 AND is_default = true AND deleted_at IS NULL LIMIT 1`, [userid]);
  const country: string = addr.rows[0]?.country ?? '';
  const { rows } = await db.query(
    `SELECT rate, free_over FROM shipping_rates
     WHERE active AND lower(country) IN (lower($1), '*')
     ORDER BY (country = '*') ASC LIMIT 1`, [country]);
  if (!rows[0]) return undefined;
  return { rate: Number(rows[0].rate), freeOver: rows[0].free_over === null ? Infinity : Number(rows[0].free_over) };
};
