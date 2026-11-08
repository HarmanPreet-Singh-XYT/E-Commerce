import { PoolClient } from 'pg';
import { CheckoutError } from './errors';

export interface StockLine {
  productid: number;
  quantity: number;
}

const byProduct = (lines: StockLine[]): [number, number][] => {
  const totals = new Map<number, number>();
  for (const l of lines) totals.set(l.productid, (totals.get(l.productid) ?? 0) + l.quantity);
  // Fixed lock order so two checkouts touching the same products can't deadlock.
  return [...totals.entries()].sort((a, b) => a[0] - b[0]);
};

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
};

/** Returns an order's items to stock (cancellation, failed payment, received return). */
export const restoreStockForOrder = async (conn: PoolClient, orderid: number): Promise<void> => {
  const { rows } = await conn.query(`SELECT productid, quantity FROM orderitems WHERE orderid = $1`, [orderid]);
  for (const [productid, qty] of byProduct(rows)) {
    await conn.query(`UPDATE products SET stock = stock + $2 WHERE productid = $1`, [productid, qty]);
    await conn.query(`UPDATE productparams SET sold = GREATEST(COALESCE(sold, 0) - $2, 0) WHERE productid = $1`, [productid, qty]);
  }
};
