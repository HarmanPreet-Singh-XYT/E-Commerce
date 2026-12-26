import { PoolClient } from 'pg';

export interface CartInput {
  productID: number;
  colorID: number;
  sizeID: number;
  quantity: number;
}

export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 99;

/**
 * Adds items (from a browser-held cart) to a user's server cart, inside the
 * caller's transaction. Never trusts the input: each line must be a real,
 * unarchived product whose colour/size belong to it. Bad lines are skipped
 * rather than failing the whole cart, and quantities merge with what's there.
 */
export const addItemsToCart = async (conn: PoolClient, userid: number, items: CartInput[]): Promise<{ added: number; skipped: number }> => {
  let added = 0;
  let skipped = 0;
  for (const it of items.slice(0, MAX_CART_LINES)) {
    const qty = Math.min(Math.max(Math.trunc(Number(it.quantity)) || 0, 0), MAX_LINE_QUANTITY);
    const { rows } = await conn.query(
      `SELECT p.productid, p.track_inventory, p.allow_backorder, p.preorder_enabled,
              (SELECT COUNT(*) FROM productcolors WHERE productid = p.productid)::int AS ncolors,
              (SELECT COUNT(*) FROM productsizes  WHERE productid = p.productid)::int AS nsizes,
              EXISTS (SELECT 1 FROM productcolors WHERE productid = p.productid AND colorid = $2) AS color_ok,
              EXISTS (SELECT 1 FROM productsizes  WHERE productid = p.productid AND sizeid  = $3) AS size_ok,
              COALESCE((SELECT instock FROM productsizes  WHERE productid = p.productid AND sizeid  = $3), false) AS size_instock
       FROM products p
       WHERE p.productid = $1 AND p.archived_at IS NULL
         AND (p.stock > 0 OR NOT p.track_inventory OR p.allow_backorder OR p.preorder_enabled)`, [it.productID, it.colorID, it.sizeID]);
    const p = rows[0];
    const mayOversell = p && (p.track_inventory === false || p.allow_backorder === true || p.preorder_enabled === true);
    // A product with options needs a valid, available choice; one without must not be given a made-up one.
    const colorOk = p && (p.ncolors > 0 ? p.color_ok : !it.colorID);
    const sizeOk = p && (p.nsizes > 0 ? p.size_ok && (p.size_instock || mayOversell) : !it.sizeID);
    if (!p || !colorOk || !sizeOk || qty < 1) { skipped++; continue; }
    const colorID = p.ncolors > 0 ? it.colorID : null;
    const sizeID = p.nsizes > 0 ? it.sizeID : null;

    const existing = await conn.query(
      `SELECT cartitemid FROM cartitems WHERE userid = $1 AND productid = $2
         AND colorid IS NOT DISTINCT FROM $3 AND sizeid IS NOT DISTINCT FROM $4`, [userid, it.productID, colorID, sizeID]);
    if (existing.rows[0]) {
      await conn.query(`UPDATE cartitems SET quantity = LEAST(quantity + $2, $3) WHERE cartitemid = $1`, [existing.rows[0].cartitemid, qty, MAX_LINE_QUANTITY]);
    } else {
      await conn.query(
        `INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,$3,$4,$5)`, [userid, it.productID, qty, sizeID, colorID]);
    }
    added++;
  }
  skipped += Math.max(items.length - MAX_CART_LINES, 0);
  return { added, skipped };
};
