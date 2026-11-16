import { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

/**
 * Faceted filtering for product lists.
 *
 * The listing filters were price, rating, brand and in-stock — no attribute facets and no
 * counts, so a shopper on a large category could not narrow it by colour or size, and
 * could not see how many results a choice would leave.
 *
 * Each facet is counted with the *other* filters applied but not its own, so choosing
 * "Blue" still shows the sizes that exist in blue — otherwise the sizes would collapse to
 * the one already selected.
 */

export interface FacetValue { value: string; label: string; count: number }
export interface Facet { key: string; label: string; values: FacetValue[] }

export interface ActiveFilters {
  brand?: string | null;
  color?: string | null;
  size?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  minRating?: number | null;
  inStock?: boolean;
}

/** An optional restriction to one category, applied to every facet query. */
export interface Scope { categoryid?: number | null }

const BASE = `products.archived_at IS NULL AND products.online_store`;

/**
 * The WHERE clauses for a set of filters, numbered from `$1`.
 *
 * `skip` leaves one filter out, which is what makes a facet show the alternatives that are
 * still reachable rather than only the value already chosen.
 */
export const filterSql = (f: ActiveFilters, skip?: keyof ActiveFilters, scope?: Scope): { sql: string; args: unknown[] } => {
  const clauses: string[] = [BASE];
  const args: unknown[] = [];
  const add = (fragment: (n: number) => string, value: unknown) => {
    args.push(value);
    clauses.push(fragment(args.length));
  };

  if (skip !== 'brand' && f.brand) add(n => `lower(b.name) = lower($${n})`, f.brand);
  if (skip !== 'minPrice' && f.minPrice !== null && f.minPrice !== undefined) add(n => `products.discount >= $${n}`, f.minPrice);
  if (skip !== 'maxPrice' && f.maxPrice !== null && f.maxPrice !== undefined) add(n => `products.discount <= $${n}`, f.maxPrice);
  if (skip !== 'minRating' && f.minRating !== null && f.minRating !== undefined) add(n => `productparams.stars >= $${n}`, f.minRating);
  if (skip !== 'inStock' && f.inStock) clauses.push(`products.stock > 0`);
  if (skip !== 'color' && f.color) add(n => `EXISTS (SELECT 1 FROM productcolors pc WHERE pc.productid = products.productid AND lower(pc.colorname) = lower($${n}))`, f.color);
  if (skip !== 'size' && f.size) add(n => `EXISTS (SELECT 1 FROM productsizes ps WHERE ps.productid = products.productid AND lower(ps.sizename) = lower($${n}))`, f.size);
  if (scope?.categoryid) add(n => `products.categoryid = $${n}`, scope.categoryid);

  return { sql: clauses.join(' AND '), args };
};

const FROM = `FROM products
  INNER JOIN productparams ON products.productid = productparams.productid
  LEFT JOIN brands b ON b.brandid = products.brandid`;

const toValues = (rows: { label: string | null; count: number }[]): FacetValue[] =>
  rows.filter(r => r.label && Number(r.count) > 0)
    .map(r => ({ value: String(r.label), label: String(r.label), count: Number(r.count) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/** Brand values with counts, for the filters other than brand. */
const brandFacet = async (db: Db, f: ActiveFilters, scope?: Scope): Promise<FacetValue[]> => {
  const { sql, args } = filterSql(f, 'brand', scope);
  const rows = (await db.query(
    `SELECT b.name AS label, COUNT(*)::int AS count ${FROM} WHERE ${sql} AND b.name IS NOT NULL GROUP BY b.name ORDER BY b.name`, args)).rows;
  return toValues(rows as { label: string; count: number }[]);
};

/** Colour or size options with counts, joined from their own table. */
const optionFacet = async (
  db: Db, table: 'productcolors' | 'productsizes', column: 'colorname' | 'sizename',
  f: ActiveFilters, skip: 'color' | 'size', scope?: Scope,
): Promise<FacetValue[]> => {
  const { sql, args } = filterSql(f, skip, scope);
  const rows = (await db.query(
    `SELECT o.${column} AS label, COUNT(DISTINCT products.productid)::int AS count
     FROM products
     INNER JOIN productparams ON products.productid = productparams.productid
     LEFT JOIN brands b ON b.brandid = products.brandid
     INNER JOIN ${table} o ON o.productid = products.productid
     WHERE ${sql} GROUP BY o.${column}`, args)).rows;
  return toValues(rows as { label: string; count: number }[]);
};

const PRICE_BANDS: { label: string; min: number; max: number | null }[] = [
  { label: 'Under 25', min: 0, max: 25 },
  { label: '25 to 50', min: 25, max: 50 },
  { label: '50 to 100', min: 50, max: 100 },
  { label: '100 to 250', min: 100, max: 250 },
  { label: '250 and over', min: 250, max: null },
];

/** Price bands with counts, so the price filter starts from something real. */
const priceFacet = async (db: Db, f: ActiveFilters, scope?: Scope): Promise<FacetValue[]> => {
  // Both price bounds are ignored here: the point is to show what other bands hold.
  const withoutPrice = { ...f, minPrice: null, maxPrice: null };
  const { sql, args } = filterSql(withoutPrice, undefined, scope);
  const rows = (await db.query(
    `SELECT products.discount ${FROM} WHERE ${sql} AND products.discount IS NOT NULL`, args)).rows as { discount: string }[];
  const counts = new Map<string, number>();
  for (const r of rows) {
    const price = Number(r.discount);
    if (!Number.isFinite(price)) continue;
    const band = PRICE_BANDS.find(b => price >= b.min && (b.max === null || price < b.max));
    if (band) counts.set(band.label, (counts.get(band.label) ?? 0) + 1);
  }
  return PRICE_BANDS.filter(b => (counts.get(b.label) ?? 0) > 0)
    .map(b => ({ value: b.label, label: b.label, count: counts.get(b.label) as number }));
};

/** Every facet for the current selection. Empty facets are dropped rather than shown blank. */
export const buildFacets = async (db: Db, filters: ActiveFilters, scope?: Scope): Promise<Facet[]> => {
  const [brands, colors, sizes, price] = await Promise.all([
    brandFacet(db, filters, scope),
    optionFacet(db, 'productcolors', 'colorname', filters, 'color', scope),
    optionFacet(db, 'productsizes', 'sizename', filters, 'size', scope),
    priceFacet(db, filters, scope),
  ]);
  return [
    { key: 'price', label: 'Price', values: price },
    { key: 'brand', label: 'Brand', values: brands },
    { key: 'color', label: 'Colour', values: colors },
    { key: 'size', label: 'Size', values: sizes },
  ].filter(f => f.values.length > 0);
};

/** Reads the filters out of a query string, ignoring anything malformed rather than failing. */
export const readFilters = (q: Record<string, unknown>): ActiveFilters => {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const number = (v: unknown) => {
    const n = Number(v);
    return typeof v === 'string' && v.trim() !== '' && Number.isFinite(n) ? n : null;
  };
  return {
    brand: text(q.brand), color: text(q.color), size: text(q.size),
    minPrice: number(q.minPrice), maxPrice: number(q.maxPrice), minRating: number(q.minRating),
    inStock: q.inStock === 'true' || q.inStock === '1',
  };
};

/** The price band a shopper chose, turned back into numeric bounds. */
export const bandBounds = (band: string | null | undefined): { min: number | null; max: number | null } => {
  const found = PRICE_BANDS.find(b => b.label.toLowerCase() === (band ?? '').toLowerCase());
  return found ? { min: found.min, max: found.max } : { min: null, max: null };
};
