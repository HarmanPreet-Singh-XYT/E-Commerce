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
    const r = await conn.query(
      `UPDATE products SET stock = stock - $2 WHERE productid = $1 AND stock >= $2`,
      [productid, qty],
    );
    if (r.rowCount === 0) throw new CheckoutError('OUT_OF_STOCK', 'Insufficient stock', { productid });
    await conn.query(`UPDATE productparams SET sold = COALESCE(sold, 0) + $2 WHERE productid = $1`, [productid, qty]);
  }
  // A size or colour with its own count is a second pool: NULL means "not tracked", so the guard lets it through.
  for (const key of ['sizeid', 'colorid'] as const) {
    for (const [id, qty] of byVariant(lines, key)) {
      const r = await conn.query(
        `UPDATE ${VARIANT_TABLE[key]} SET stock = stock - $2 WHERE ${key} = $1 AND (stock IS NULL OR stock >= $2)`, [id, qty]);
      if (r.rowCount === 0) throw new CheckoutError('OUT_OF_STOCK', 'Selected option is out of stock', { [key]: id });
    }
  }
  // A colour + size pairing with a stock count is a third pool; one without a row (or with only a price) is not counted separately.
  for (const [colorid, sizeid, qty] of byCombination(lines)) {
    const r = await conn.query(`UPDATE product_variants SET stock = stock - $3 WHERE colorid = $1 AND sizeid = $2 AND (stock IS NULL OR stock >= $3)`, [colorid, sizeid, qty]);
    if (r.rowCount === 0 && (await conn.query(`SELECT 1 FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [colorid, sizeid])).rowCount) {
      throw new CheckoutError('OUT_OF_STOCK', 'Selected colour and size is out of stock', { colorid, sizeid });
    }
  }
};

/** Puts goods back on the shelf, including the size/colour counts that were tracked. */
export const restoreStock = async (conn: PoolClient, lines: StockLine[]): Promise<void> => {
  for (const [productid, qty] of byProduct(lines)) {
    await conn.query(`UPDATE products SET stock = stock + $2 WHERE productid = $1`, [productid, qty]);
    await conn.query(`UPDATE productparams SET sold = GREATEST(COALESCE(sold, 0) - $2, 0) WHERE productid = $1`, [productid, qty]);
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
