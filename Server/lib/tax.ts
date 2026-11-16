import { Pool, PoolClient } from 'pg';
import { getConfig } from './config';
import { toCents } from './pricing';

type Db = Pool | PoolClient;

export type TaxClass = 'standard' | 'reduced' | 'zero' | 'exempt';

export interface TaxRate {
  taxClass: TaxClass;
  ratePercent: number;
  label: string;
  /** False when nothing matched the destination and the store's configured rate was used. */
  fromTable: boolean;
}

export interface TaxLine {
  taxClass: TaxClass;
  /** Goods value for this class, in currency units, after the discount's share. */
  subtotal: number;
}

export interface TaxBreakdownRow {
  taxClass: TaxClass;
  label: string;
  ratePercent: number;
  /** What the tax came to for this class. */
  amount: number;
  /** The goods value it was charged on. */
  taxable: number;
}

/** The destination a sale is taxed in. Country is required; region narrows it. */
export interface TaxDestination {
  country?: string | null;
  region?: string | null;
  /** A tax-exempt customer pays no tax whatever the destination says. */
  exempt?: boolean;
}

const CLASSES: TaxClass[] = ['standard', 'reduced', 'zero', 'exempt'];

const normCountry = (c?: string | null) => (c ?? '').trim().toUpperCase().slice(0, 2);
const normRegion = (r?: string | null) => (r ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Resolves the rates that apply to one destination.
 *
 * Precedence, most specific first: a region-specific row, then the country's own row,
 * then the '*' fallback row, then the store's configured percentage. That ordering is
 * what lets a store add only the regions whose rules differ from the country's.
 *
 * An exempt customer gets 0% for every class, and zero/exempt product classes are 0%
 * everywhere, so those never depend on the table at all.
 */
export const resolveTaxRates = async (db: Db, destination: TaxDestination): Promise<Map<TaxClass, TaxRate>> => {
  const cfg = getConfig();
  const country = normCountry(destination.country);
  const region = normRegion(destination.region);

  const configured = (c: TaxClass): number =>
    c === 'zero' || c === 'exempt' ? 0 : c === 'reduced' ? cfg.taxReducedPercent : cfg.taxRatePercent;

  const result = new Map<TaxClass, TaxRate>();
  for (const c of CLASSES) {
    result.set(c, { taxClass: c, ratePercent: destination.exempt ? 0 : configured(c), label: 'Tax', fromTable: false });
  }
  if (destination.exempt) return result;

  let rows: { country: string; region: string | null; tax_class: TaxClass; rate_percent: string; label: string }[] = [];
  try {
    rows = (await db.query(
      `SELECT country, region, tax_class, rate_percent, label
       FROM tax_rates
       WHERE active AND country = ANY($1::varchar[]) AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)`,
      [[country, '*'].filter(Boolean)])).rows;
  } catch {
    // A store on an older schema keeps working on its configured rates.
    return result;
  }

  // Score so the most specific live row wins: region+country beats country beats '*'.
  const score = (r: { country: string; region: string | null }) =>
    (r.country !== '*' ? 2 : 0) + (r.region && normRegion(r.region) === region && region ? 1 : 0);
  const isForDestination = (r: { country: string; region: string | null }) =>
    r.country === '*' ? !r.region : (!r.region || normRegion(r.region) === region);

  for (const c of CLASSES) {
    const candidates = rows.filter(r => r.tax_class === c && isForDestination(r));
    if (!candidates.length) continue;
    candidates.sort((a, b) => score(b) - score(a));
    const best = candidates[0];
    // zero/exempt are always 0% regardless of what a row claims.
    const rate = c === 'zero' || c === 'exempt' ? 0 : Number(best.rate_percent);
    result.set(c, { taxClass: c, ratePercent: Number.isFinite(rate) ? rate : configured(c), label: best.label || 'Tax', fromTable: true });
  }
  return result;
};

/**
 * The tax owed, split per rate. Works in integer cents like the rest of pricing, and
 * the discount is shared across classes in proportion so a coupon lowers each class's
 * tax by its share — the same rule the single-rate calculation used.
 */
export const taxFor = (lines: TaxLine[] | undefined, taxableTotal: number, subtotal: number, rates: Map<TaxClass, TaxRate>): { total: number; rows: TaxBreakdownRow[] } => {
  const total = toCents(taxableTotal);
  const sub = toCents(subtotal);
  if (!lines?.length || sub <= 0) {
    const rate = rates.get('standard')?.ratePercent ?? 0;
    const amount = Math.round((total * rate) / 100);
    return {
      total: fromCents(amount),
      rows: total > 0 ? [{ taxClass: 'standard', label: rates.get('standard')?.label ?? 'Tax', ratePercent: rate, amount: fromCents(amount), taxable: fromCents(total) }] : [],
    };
  }
  const byClass = new Map<TaxClass, number>();
  for (const l of lines) byClass.set(l.taxClass, (byClass.get(l.taxClass) ?? 0) + toCents(l.subtotal));

  // Share the taxable amount across the classes in whole cents so the rows add up exactly.
  const classes = [...byClass.entries()].filter(([, cents]) => cents > 0);
  const rows: TaxBreakdownRow[] = [];
  let assigned = 0;
  classes.forEach(([taxClass, cents], i) => {
    const share = i === classes.length - 1 ? total - assigned : Math.round((total * cents) / sub);
    assigned += share;
    const rate = rates.get(taxClass)?.ratePercent ?? 0;
    const amount = Math.round((share * rate) / 100);
    if (share === 0 && amount === 0) return;
    rows.push({ taxClass, label: rates.get(taxClass)?.label ?? 'Tax', ratePercent: rate, amount: fromCents(amount), taxable: fromCents(share) });
  });
  // Returned in currency units, matching every other figure in Pricing.
  return { total: fromCents(rows.reduce((s, r) => s + toCents(r.amount), 0)), rows };
};

const fromCents = (c: number) => c / 100;

/** Parses a stored breakdown back out of an order row (jsonb comes back already parsed). */
export const parseBreakdown = (v: unknown): TaxBreakdownRow[] => {
  if (!v) return [];
  try {
    const parsed = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(parsed) ? parsed as TaxBreakdownRow[] : [];
  } catch {
    return [];
  }
};
