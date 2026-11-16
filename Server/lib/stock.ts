import { PoolClient } from 'pg';
import { CheckoutError } from './errors';

export interface StockLine {
  productid: number;
  quantity: number;
  sizeid?: number | null;
  colorid?: number | null;
}

const byProduct = (lines: StockLine[]): [number, number][] => {
  const totals = new Map<number, number>();
  for (const l of lines) totals.set(l.productid, (totals.get(l.productid) ?? 0) + l.quantity);
  // Fixed lock order so two checkouts touching the same products can't deadlock.
  return [...totals.entries()].sort((a, b) => a[0] - b[0]);
};

const byVariant = (lines: StockLine[], key: 'sizeid' | 'colorid'): [number, number][] => {
  const totals = new Map<number, number>();
  for (const l of lines) if (l[key]) totals.set(l[key] as number, (totals.get(l[key] as number) ?? 0) + l.quantity);
  return [...totals.entries()].sort((a, b) => a[0] - b[0]);
};
/** Totals per colour + size pair, in a fixed order so concurrent checkouts lock rows the same way. */
const byCombination = (lines: StockLine[]): [number, number, number][] => {
  const totals = new Map<string, [number, number, number]>();
  for (const l of lines) {
    if (!l.colorid || !l.sizeid) continue;
    const k = `${l.colorid}:${l.sizeid}`;
    totals.set(k, [l.colorid, l.sizeid, (totals.get(k)?.[2] ?? 0) + l.quantity]);
  }
  return [...totals.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
};
const VARIANT_TABLE = { sizeid: 'productsizes', colorid: 'productcolors' } as const;

/**
 * Atomically takes stock. The `stock >= qty` guard lives in the UPDATE, so
 * concurrent buyers can never push stock below zero (the CHECK constraint
 * is the backstop).
 */
export const reserveStock = async (conn: PoolClient, lines: StockLine[]): Promise<void> => {
  for (const [productid, qty] of byProduct(lines)) {
    // track_inventory=false means the product is always sellable; allow_backorder sells past zero but never stores a
    // negative count (the column's CHECK constraint stays happy).
    const r = await conn.query(
      `UPDATE products SET stock = CASE WHEN NOT track_inventory THEN stock WHEN allow_backorder OR preorder_enabled THEN GREATEST(stock - $2, 0) ELSE stock - $2 END
       WHERE productid = $1 AND (NOT track_inventory OR allow_backorder OR preorder_enabled OR stock >= $2)`,
      [productid, qty],
    );
    if (r.rowCount === 0) throw new CheckoutError('OUT_OF_STOCK', 'Insufficient stock', { productid });
    await conn.query(`UPDATE productparams SET sold = COALESCE(sold, 0) + $2 WHERE productid = $1`, [productid, qty]);
    await allocateFromLocations(conn, productid, qty);
  }
  // A size or colour with its own count is a second pool: NULL means "not tracked", so the guard lets it through.
  // The product's own backorder/untracked settings win over a pool, so a backordered product can still be bought.
  for (const key of ['sizeid', 'colorid'] as const) {
    const table = VARIANT_TABLE[key];
    for (const [id, qty] of byVariant(lines, key)) {
      const r = await conn.query(
        `UPDATE ${table} t
         SET stock = CASE WHEN NOT p.track_inventory THEN t.stock WHEN t.stock IS NULL THEN NULL
                          WHEN p.allow_backorder OR p.preorder_enabled THEN GREATEST(t.stock - $2, 0) ELSE t.stock - $2 END
         FROM products p
         WHERE t.${key} = $1 AND p.productid = t.productid
           AND (NOT p.track_inventory OR p.allow_backorder OR p.preorder_enabled OR t.stock IS NULL OR t.stock >= $2)`, [id, qty]);
      if (r.rowCount === 0) throw new CheckoutError('OUT_OF_STOCK', 'Selected option is out of stock', { [key]: id });
    }
  }
  // A colour + size pairing with a stock count is a third pool; one without a row (or with only a price) is not counted separately.
  for (const [colorid, sizeid, qty] of byCombination(lines)) {
    const r = await conn.query(
      `UPDATE product_variants pv
       SET stock = CASE WHEN NOT p.track_inventory THEN pv.stock WHEN pv.stock IS NULL THEN NULL
                        WHEN p.allow_backorder OR p.preorder_enabled THEN GREATEST(pv.stock - $3, 0) ELSE pv.stock - $3 END
       FROM products p
       WHERE pv.colorid = $1 AND pv.sizeid = $2 AND p.productid = pv.productid
         AND (NOT p.track_inventory OR p.allow_backorder OR p.preorder_enabled OR pv.stock IS NULL OR pv.stock >= $3)`, [colorid, sizeid, qty]);
    if (r.rowCount === 0 && (await conn.query(`SELECT 1 FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [colorid, sizeid])).rowCount) {
      throw new CheckoutError('OUT_OF_STOCK', 'Selected colour and size is out of stock', { colorid, sizeid });
    }
  }
};


/**
 * Takes `qty` out of the per-location rows, so the warehouse picture matches what was sold.
 *
 * The default location is drawn down first (that is the one a single-warehouse store uses),
 * then any other location with stock, fullest first. When the levels do not add up to the
 * quantity — a store that never split its stock — the default row is clamped instead of
 * going negative, because `products.stock` is still the authoritative guard.
 */
export const allocateFromLocations = async (conn: PoolClient, productid: number, qty: number): Promise<void> => {
  const tracked = (await conn.query(`SELECT track_inventory FROM products WHERE productid = $1`, [productid])).rows[0]?.track_inventory;
  if (!tracked) return;
  // A product created outside the admin (an import, a fixture, this API) may have no
  // location rows at all. Seed the default location so the sale has somewhere to come
  // from; other locations start empty.
  //
  // `products.stock` was ALREADY decremented by the caller, so the pre-sale total is
  // stock + qty. Seeding with the post-decrement value and then subtracting again would
  // take the quantity out twice.
  await conn.query(
    `INSERT INTO inventory_levels (productid, locationid, stock)
     SELECT p.productid, l.locationid, CASE WHEN l.is_default THEN p.stock + $2 ELSE 0 END
     FROM products p CROSS JOIN locations l
     WHERE p.productid = $1 AND l.active ON CONFLICT DO NOTHING`, [productid, qty]);

  const levels = (await conn.query(
    `SELECT il.locationid, il.stock, l.is_default
     FROM inventory_levels il JOIN locations l ON l.locationid = il.locationid
     WHERE il.productid = $1 AND l.active
     ORDER BY l.is_default DESC, il.stock DESC, il.locationid`, [productid])).rows as { locationid: number; stock: number; is_default: boolean }[];

  let left = qty;
  for (const l of levels) {
    if (left <= 0) break;
    const take = Math.min(l.stock, left);
    if (take <= 0) continue;
    await conn.query(`UPDATE inventory_levels SET stock = stock - $3 WHERE productid = $1 AND locationid = $2`, [productid, l.locationid, take]);
    left -= take;
  }
  // Only when the levels genuinely could not cover the sale (a store that has never split
  // its stock) does the default row absorb the rest. Guarded so it can never zero a row
  // that was already drawn down correctly.
  if (left > 0) {
    await conn.query(
      `UPDATE inventory_levels il SET stock = GREATEST(il.stock - $2, 0)
       FROM locations l WHERE il.productid = $1 AND il.locationid = l.locationid AND l.is_default`, [productid, left]);
  }
};

/** Puts goods back on the shelf, including the size/colour counts that were tracked. */
export const restoreStock = async (conn: PoolClient, lines: StockLine[]): Promise<void> => {
  for (const [productid, qty] of byProduct(lines)) {
    await conn.query(`UPDATE products SET stock = stock + $2 WHERE productid = $1`, [productid, qty]);
    await conn.query(`UPDATE productparams SET sold = GREATEST(COALESCE(sold, 0) - $2, 0) WHERE productid = $1`, [productid, qty]);
    // Goods come back to the default location: it is where a single-warehouse store keeps
    // everything, and a return gives no reliable way to know which location shipped it.
    await conn.query(`INSERT INTO inventory_levels (productid, locationid, stock) SELECT $1, l.locationid, 0 FROM locations l WHERE l.is_default ON CONFLICT DO NOTHING`, [productid]);
    await conn.query(`UPDATE inventory_levels il SET stock = il.stock + $2 FROM locations l WHERE il.productid = $1 AND il.locationid = l.locationid AND l.is_default`, [productid, qty]);
  }
  for (const key of ['sizeid', 'colorid'] as const) {
    for (const [id, qty] of byVariant(lines, key)) {
      await conn.query(`UPDATE ${VARIANT_TABLE[key]} SET stock = stock + $2 WHERE ${key} = $1`, [id, qty]); // NULL stays NULL
    }
  }
  for (const [colorid, sizeid, qty] of byCombination(lines)) {
    await conn.query(`UPDATE product_variants SET stock = stock + $3 WHERE colorid = $1 AND sizeid = $2`, [colorid, sizeid, qty]);
  }
};

/** Returns an order's items to stock (cancellation, failed payment, received return). */
export const restoreStockForOrder = async (conn: PoolClient, orderid: number): Promise<void> => {
  const { rows } = await conn.query(`SELECT productid, quantity, sizeid, colorid FROM orderitems WHERE orderid = $1`, [orderid]);
  await restoreStock(conn, rows);
};
