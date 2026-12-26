import { PoolClient } from 'pg';
import { CheckoutError } from './errors';

/** How much of each pool was actually taken out of stock for one line. */
export interface StockTaken {
  product: number;
  size?: number;
  color?: number;
  combo?: number;
}

export interface StockLine {
  productid: number;
  quantity: number;
  sizeid?: number | null;
  colorid?: number | null;
  /** The stock actually taken for this line, when known (stored on orderitems). */
  stock_taken?: StockTaken | null;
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
const byCombination = (lines: StockLine[]): [number, number, number, number][] => {
  const totals = new Map<string, [number, number, number, number]>();
  for (const l of lines) {
    if (!l.colorid || !l.sizeid) continue;
    const k = `${l.productid}:${l.colorid}:${l.sizeid}`;
    const prev = totals.get(k);
    if (prev) prev[3] += l.quantity;
    else totals.set(k, [l.productid, l.colorid, l.sizeid, l.quantity]);
  }
  return [...totals.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
};
const VARIANT_TABLE = { sizeid: 'productsizes', colorid: 'productcolors' } as const;

/** Spreads the amount actually taken across the lines that consumed that pool, in line order. */
const spread = (indices: number[], total: number, lines: StockLine[], apply: (index: number, amount: number) => void): void => {
  let left = total;
  for (const i of indices) {
    if (left <= 0) break;
    const amount = Math.min(left, lines[i].quantity);
    if (amount > 0) apply(i, amount);
    left -= amount;
  }
};

/**
 * Atomically takes stock, returning how much of each pool was actually taken for every line.
 * Backorder/preorder sales never push a count below zero, untracked items never change one,
 * and recording the real taken amounts is what lets a later restore put back exactly what left.
 */
export const reserveStock = async (conn: PoolClient, lines: StockLine[]): Promise<StockTaken[]> => {
  const taken: StockTaken[] = lines.map(() => ({ product: 0 }));
  const productIds = [...new Set(lines.map(l => l.productid))].sort((a, b) => a - b);
  if (productIds.length) {
    const rows = (await conn.query(
      `SELECT productid, stock, track_inventory, allow_backorder, preorder_enabled
       FROM products WHERE productid = ANY($1) ORDER BY productid FOR UPDATE`, [productIds])).rows;
    const byId = new Map(rows.map(r => [Number(r.productid), r]));
    for (const id of productIds) {
      const p = byId.get(id);
      if (!p) throw new CheckoutError('OUT_OF_STOCK', 'Insufficient stock', { productid: id });
      const indices = lines.map((l, i) => (l.productid === id ? i : -1)).filter(i => i >= 0);
      const qty = indices.reduce((n, i) => n + lines[i].quantity, 0);
      if (p.track_inventory) {
        const mayOversell = p.allow_backorder === true || p.preorder_enabled === true;
        if (!mayOversell && Number(p.stock) < qty) throw new CheckoutError('OUT_OF_STOCK', 'Insufficient stock', { productid: id });
        const takeTotal = mayOversell ? Math.min(Math.max(Number(p.stock), 0), qty) : qty;
        if (takeTotal > 0) await conn.query(`UPDATE products SET stock = stock - $2 WHERE productid = $1`, [id, takeTotal]);
        spread(indices, takeTotal, lines, (i, amount) => { taken[i].product += amount; });
      }
      await conn.query(`UPDATE productparams SET sold = COALESCE(sold, 0) + $2 WHERE productid = $1`, [id, qty]);
      await allocateFromLocations(conn, id, qty);
    }
  }

  // A size or colour with its own count is a second pool. NULL means "not tracked", so the guard lets it through.
  // The product's own backorder/untracked settings win over a pool, so a backordered product can still be bought.
  for (const key of ['sizeid', 'colorid'] as const) {
    const table = VARIANT_TABLE[key];
    const prop = key === 'sizeid' ? 'size' : 'color';
    const ids = [...new Set(lines.map(l => l[key]).filter((v): v is number => !!v))].sort((a, b) => a - b);
    if (!ids.length) continue;
    const rows = (await conn.query(
      `SELECT t.${key} AS id, t.stock, t.productid, p.track_inventory, p.allow_backorder, p.preorder_enabled
       FROM ${table} t JOIN products p ON p.productid = t.productid
       WHERE t.${key} = ANY($1) ORDER BY t.${key} FOR UPDATE OF t`, [ids])).rows;
    const byId = new Map(rows.map(r => [Number(r.id), r]));
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) throw new CheckoutError('OUT_OF_STOCK', 'Selected option is out of stock', { [key]: id });
      const indices = lines.map((l, i) => (l[key] === id ? i : -1)).filter(i => i >= 0);
      const qty = indices.reduce((n, i) => n + lines[i].quantity, 0);
      if (!r.track_inventory || r.stock === null) continue;
      const mayOversell = r.allow_backorder === true || r.preorder_enabled === true;
      if (!mayOversell && Number(r.stock) < qty) throw new CheckoutError('OUT_OF_STOCK', 'Selected option is out of stock', { [key]: id });
      const takeTotal = mayOversell ? Math.min(Math.max(Number(r.stock), 0), qty) : qty;
      if (takeTotal > 0) await conn.query(`UPDATE ${table} SET stock = stock - $2 WHERE ${key} = $1`, [id, takeTotal]);
      spread(indices, takeTotal, lines, (i, amount) => { taken[i][prop] = (taken[i][prop] ?? 0) + amount; });
    }
  }

  // A colour + size pairing with a stock count is a third pool; one without a row (or with null stock) is not counted separately.
  const combos = byCombination(lines);
  if (combos.length) {
    const productIds = [...new Set(combos.map(c => c[0]))].sort((a, b) => a - b);
    const rows = (await conn.query(
      `SELECT pv.productid, pv.colorid, pv.sizeid, pv.stock, p.track_inventory, p.allow_backorder, p.preorder_enabled
       FROM product_variants pv JOIN products p ON p.productid = pv.productid
       WHERE pv.productid = ANY($1) ORDER BY pv.productid, pv.colorid, pv.sizeid FOR UPDATE OF pv`, [productIds])).rows;
    const byKey = new Map(rows.map(r => [`${r.productid}:${r.colorid}:${r.sizeid}`, r]));
    for (const [productid, colorid, sizeid, qty] of combos) {
      const r = byKey.get(`${productid}:${colorid}:${sizeid}`);
      if (!r || !r.track_inventory || r.stock === null) continue;
      const mayOversell = r.allow_backorder === true || r.preorder_enabled === true;
      if (!mayOversell && Number(r.stock) < qty) {
        throw new CheckoutError('OUT_OF_STOCK', 'Selected colour and size is out of stock', { colorid, sizeid });
      }
      const takeTotal = mayOversell ? Math.min(Math.max(Number(r.stock), 0), qty) : qty;
      if (takeTotal > 0) {
        await conn.query(`UPDATE product_variants SET stock = stock - $3 WHERE productid = $1 AND colorid = $2 AND sizeid = $4`, [productid, colorid, takeTotal, sizeid]);
      }
      const indices = lines.map((l, i) => (l.productid === productid && l.colorid === colorid && l.sizeid === sizeid ? i : -1)).filter(i => i >= 0);
      spread(indices, takeTotal, lines, (i, amount) => { taken[i].combo = (taken[i].combo ?? 0) + amount; });
    }
  }
  return taken;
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

/** Puts goods back on the shelf, using what was actually taken when it is known. */
export const restoreStock = async (conn: PoolClient, lines: StockLine[]): Promise<void> => {
  const productQty = new Map<number, number>();
  const productTaken = new Map<number, number>();
  const sizeTaken = new Map<number, number>();
  const colorTaken = new Map<number, number>();
  const comboTaken = new Map<string, [number, number, number, number]>();
  for (const l of lines) {
    productQty.set(l.productid, (productQty.get(l.productid) ?? 0) + l.quantity);
    const taken = typeof l.stock_taken === 'string' ? JSON.parse(l.stock_taken) : l.stock_taken;
    productTaken.set(l.productid, (productTaken.get(l.productid) ?? 0) + (taken ? Number(taken.product) || 0 : l.quantity));
    if (l.sizeid) sizeTaken.set(l.sizeid, (sizeTaken.get(l.sizeid) ?? 0) + (taken ? Number(taken.size) || 0 : l.quantity));
    if (l.colorid) colorTaken.set(l.colorid, (colorTaken.get(l.colorid) ?? 0) + (taken ? Number(taken.color) || 0 : l.quantity));
    if (l.colorid && l.sizeid) {
      const key = `${l.productid}:${l.colorid}:${l.sizeid}`;
      const prev = comboTaken.get(key) ?? [l.productid, l.colorid, l.sizeid, 0];
      prev[3] += taken ? Number(taken.combo) || 0 : l.quantity;
      comboTaken.set(key, prev);
    }
  }
  const productIds = [...productQty.keys()].sort((a, b) => a - b);
  const tracked = new Map<number, boolean>();
  if (productIds.length) {
    const rows = (await conn.query(`SELECT productid, track_inventory FROM products WHERE productid = ANY($1)`, [productIds])).rows;
    for (const r of rows) tracked.set(Number(r.productid), r.track_inventory === true);
  }
  for (const [productid, qty] of productQty) {
    await conn.query(`UPDATE productparams SET sold = GREATEST(COALESCE(sold, 0) - $2, 0) WHERE productid = $1`, [productid, qty]);
    if (!tracked.get(productid)) continue;
    const amount = productTaken.get(productid) ?? 0;
    if (amount > 0) {
      await conn.query(`UPDATE products SET stock = stock + $2 WHERE productid = $1`, [productid, amount]);
      // Goods come back to the default location: it is where a single-warehouse store keeps
      // everything, and a return gives no reliable way to know which location shipped it.
      await conn.query(`INSERT INTO inventory_levels (productid, locationid, stock) SELECT $1, l.locationid, 0 FROM locations l WHERE l.is_default ON CONFLICT DO NOTHING`, [productid]);
      await conn.query(`UPDATE inventory_levels il SET stock = il.stock + $2 FROM locations l WHERE il.productid = $1 AND il.locationid = l.locationid AND l.is_default`, [productid, amount]);
    }
  }
  for (const [id, qty] of sizeTaken) {
    if (qty <= 0) continue;
    await conn.query(
      `UPDATE productsizes t SET stock = stock + $2 FROM products p
       WHERE t.sizeid = $1 AND p.productid = t.productid AND p.track_inventory`, [id, qty]);
  }
  for (const [id, qty] of colorTaken) {
    if (qty <= 0) continue;
    await conn.query(
      `UPDATE productcolors t SET stock = stock + $2 FROM products p
       WHERE t.colorid = $1 AND p.productid = t.productid AND p.track_inventory`, [id, qty]);
  }
  for (const [productid, colorid, sizeid, qty] of comboTaken.values()) {
    if (qty <= 0) continue;
    await conn.query(
      `UPDATE product_variants pv SET stock = stock + $4 FROM products p
       WHERE pv.productid = $1 AND pv.colorid = $2 AND pv.sizeid = $3 AND p.productid = pv.productid AND p.track_inventory`,
      [productid, colorid, sizeid, qty]);
  }
};

/** Returns an order's live items to stock (cancellation, failed payment, received return). */
export const restoreStockForOrder = async (conn: PoolClient, orderid: number): Promise<void> => {
  const { rows } = await conn.query(
    `SELECT productid, quantity, sizeid, colorid, stock_taken FROM orderitems
     WHERE orderid = $1 AND fulfilment_status <> 'Cancelled'`, [orderid]);
  await restoreStock(conn, rows.map(r => ({
    productid: r.productid, quantity: r.quantity, sizeid: r.sizeid, colorid: r.colorid,
    stock_taken: typeof r.stock_taken === 'string' ? JSON.parse(r.stock_taken) : r.stock_taken,
  })));
};
