import { Pool, PoolClient } from 'pg';
import { getConfig } from './config';

type Db = Pool | PoolClient;

export interface ShippingRule {
  rate: number;
  /** Subtotal (after discounts) at or above which shipping is free. Infinity = never. */
  freeOver: number;
}

/** A delivery option a shopper can pick at checkout, already priced for their basket. */
export interface ShippingServiceOption {
  serviceid: number;
  name: string;
  /** The service's configured rate. */
  rate: number;
  /** What this basket actually pays: 0 when it qualifies for the service's free-over threshold. */
  price: number;
  minDays: number;
  maxDays: number;
  freeOver: number | null;
  free: boolean;
}

/**
 * Delivery services configured for a country, priced against the basket subtotal (after discounts).
 * An empty list means the country has no services and the caller should fall back to shipping_rates / the flat fee.
 */
export const servicesForCountry = async (db: Db, country: string, subtotal = 0): Promise<ShippingServiceOption[]> => {
  const { rows } = await db.query(
    `SELECT serviceid, name, rate, min_days, max_days, free_over FROM shipping_services
     WHERE active AND lower(country) = lower($1) ORDER BY sort_order, serviceid`, [country]);
  // A service without its own free-over inherits the store-wide free-shipping offer, so the banner and the
  // checkout cannot disagree. A service that sets its own amount always wins.
  const storeFree = getConfig().freeShippingThreshold;
  const inherited = Number.isFinite(storeFree) ? storeFree : null;
  return rows.map(r => {
    const freeOver = r.free_over === null ? inherited : Number(r.free_over);
    const free = freeOver !== null && subtotal >= freeOver;
    return {
      serviceid: r.serviceid as number, name: r.name as string, rate: Number(r.rate),
      price: free ? 0 : Number(r.rate), minDays: r.min_days as number, maxDays: r.max_days as number,
      freeOver, free,
    };
  });
};

/** Looks up one service and checks it really belongs to the destination country (never trust a client-supplied id). */
export const shippingServiceById = async (db: Db, serviceid: number, country: string): Promise<ShippingServiceOption | null> => {
  const { rows } = await db.query(
    `SELECT serviceid, name, rate, min_days, max_days, free_over FROM shipping_services
     WHERE serviceid = $1 AND active AND lower(country) = lower($2)`, [serviceid, country]);
  const r = rows[0];
  if (!r) return null;
  const storeFree = getConfig().freeShippingThreshold;
  const freeOver = r.free_over === null ? (Number.isFinite(storeFree) ? storeFree : null) : Number(r.free_over);
  return { serviceid: r.serviceid, name: r.name, rate: Number(r.rate), price: Number(r.rate), minDays: r.min_days, maxDays: r.max_days, freeOver, free: false };
};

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
