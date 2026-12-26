import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { requireApiKey } from '../middleware/apiKeyAuth';
import { LIVE_ITEM } from '../lib/sql';
import { emit } from '../lib/webhooks';

/**
 * The integration API (`/api/v1`).
 *
 * Authenticated by a scoped API key (or the store's own secret). Deliberately read-mostly:
 * an integration gets orders, products and stock levels, and nothing that could move money
 * or write catalogue changes it was not given a write scope for.
 */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

const pageSchema = checkSchema({
  limit: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 100 } }, toInt: true },
  since: { in: ['query'], optional: { options: { values: 'falsy' } }, isISO8601: true },
});

const page = (req: Request) => ({
  limit: Math.min(100, Number(matchedData(req).limit ?? 50)),
  since: matchedData(req).since as string | undefined,
});

// What a key can do, so an integration can discover its limits.
router.get('/v1/me', requireApiKey(null), (req: Request, res: Response) => {
  res.json({ scopes: (req as Request & { apiScopes?: string }).apiScopes?.split(/\s+/).filter(Boolean) ?? [], api: 'v1' });
});

router.get('/v1/orders', requireApiKey('orders:read'), pageSchema, async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const { limit, since } = page(req);
  const args: unknown[] = [limit];
  let where = '';
  if (since) { args.push(since); where = `WHERE o.createdat >= $${args.length}`; }
  try {
    const orders = (await client.query(
      `SELECT o.orderid, o.order_code, o.orderstatus, o.totalamount, o.subtotal, o.discount_amount,
              o.tax_amount, o.coupon_code, o.createdat, o.updatedat, o.delivered_at, o.cancelled_at,
              o.contact_email, u.email AS customer_email, u.username AS customer_name,
              p.paymentmethod, p.paymentstatus, p.currency,
              (SELECT json_agg(json_build_object('productid', oi.productid, 'title', pr.title, 'quantity', oi.quantity,
                                                 'unit_price', oi.unit_price, 'sku', pr.sku, 'fulfilment_status', oi.fulfilment_status))
               FROM orderitems oi JOIN products pr ON pr.productid = oi.productid
               WHERE oi.orderid = o.orderid AND ${LIVE_ITEM.replace(/oi\./g, 'oi.')}) AS items
       FROM orders o
       JOIN users u ON u.userid = o.userid
       LEFT JOIN payments p ON p.orderid = o.orderid
       ${where} ORDER BY o.createdat DESC LIMIT $1`, args)).rows;
    // A cursor the integration can hand back as ?since= to pick up only what is new.
    res.json({ data: orders, next_since: orders[0]?.createdat ?? since ?? null });
  } catch (err) { fail(res, err); }
});

router.get('/v1/orders/:id', requireApiKey('orders:read'), checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const id = matchedData(req).id as number;
  try {
    const order = (await client.query(
      `SELECT o.orderid, o.order_code, o.orderstatus, o.totalamount, o.subtotal, o.discount_amount,
              o.tax_amount, o.tax_breakdown, o.coupon_code, o.createdat, o.updatedat, o.delivered_at,
              o.contact_email, u.email AS customer_email, u.username AS customer_name,
              p.paymentmethod, p.paymentstatus, p.currency, p.amount AS paid_amount
       FROM orders o JOIN users u ON u.userid = o.userid
       LEFT JOIN payments p ON p.orderid = o.orderid WHERE o.orderid = $1`, [id])).rows[0];
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const items = (await client.query(
      `SELECT oi.orderitemid, oi.productid, pr.title, pr.sku, oi.quantity, oi.unit_price,
              oi.fulfilment_status, oi.tracking_number, oi.carrier, oi.shipped_at, oi.delivered_at
       FROM orderitems oi JOIN products pr ON pr.productid = oi.productid
       WHERE oi.orderid = $1 AND ${LIVE_ITEM} ORDER BY oi.orderitemid`, [id])).rows;
    res.json({ ...order, items });
  } catch (err) { fail(res, err); }
});

router.get('/v1/products', requireApiKey('products:read'), pageSchema, async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const { limit, since } = page(req);
  const args: unknown[] = [limit];
  let where = `WHERE p.archived_at IS NULL`;
  if (since) { args.push(since); where += ` AND p.updatedat >= $${args.length}`; }
  try {
    const products = (await client.query(
      `SELECT p.productid, p.title, p.sku, p.barcode, p.price, p.discount, p.stock, p.tax_class,
              p.track_inventory, p.allow_backorder, p.online_store, p.updatedat,
              b.name AS brand, c.name AS category
       FROM products p
       LEFT JOIN brands b ON b.brandid = p.brandid
       LEFT JOIN categories c ON c.categoryid = p.categoryid
       ${where} ORDER BY p.productid LIMIT $1`, args)).rows;
    res.json({ data: products });
  } catch (err) { fail(res, err); }
});

router.get('/v1/products/:id', requireApiKey('products:read'), checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const id = matchedData(req).id as number;
  try {
    const product = (await client.query(
      `SELECT p.productid, p.title, p.description, p.sku, p.barcode, p.price, p.discount, p.stock,
              p.tax_class, p.track_inventory, p.allow_backorder, p.online_store, p.updatedat,
              b.name AS brand, c.name AS category
       FROM products p LEFT JOIN brands b ON b.brandid = p.brandid
       LEFT JOIN categories c ON c.categoryid = p.categoryid
       WHERE p.productid = $1 AND p.archived_at IS NULL`, [id])).rows[0];
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const [variants, images] = await Promise.all([
      client.query(`SELECT colorid, sizeid, stock, price FROM product_variants WHERE productid = $1`, [id]),
      client.query(`SELECT imglink, imgalt, isprimary FROM productimages WHERE productid = $1 ORDER BY isprimary DESC`, [id]),
    ]);
    res.json({ ...product, variants: variants.rows, images: images.rows });
  } catch (err) { fail(res, err); }
});

router.get('/v1/inventory', requireApiKey('inventory:read'), pageSchema, async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const { limit } = page(req);
  try {
    const levels = (await client.query(
      `SELECT p.productid, p.title, p.sku, p.stock, p.track_inventory,
              COALESCE(json_agg(json_build_object('locationid', l.locationid, 'location', l.name, 'stock', il.stock))
                       FILTER (WHERE il.locationid IS NOT NULL), '[]') AS locations
       FROM products p
       LEFT JOIN inventory_levels il ON il.productid = p.productid
       LEFT JOIN locations l ON l.locationid = il.locationid
       WHERE p.archived_at IS NULL
       GROUP BY p.productid, p.title, p.sku, p.stock, p.track_inventory
       ORDER BY p.productid LIMIT $1`, [limit])).rows;
    res.json({ data: levels });
  } catch (err) { fail(res, err); }
});

// Lets an integration set stock (e.g. after its own warehouse count).
router.put('/v1/inventory/:productid', requireApiKey('inventory:write'), checkSchema({
  productid: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
  stock: { in: ['body'], isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    // Same guard the checkout uses: the count never goes below zero. The default location
    // (and only it) mirrors the aggregate so the warehouse view stays in step.
    const r = await client.query(
      `UPDATE products SET stock = $2 WHERE productid = $1 AND archived_at IS NULL RETURNING stock, track_inventory`, [d.productid, d.stock]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    if (r.rows[0].track_inventory) {
      await client.query(`UPDATE inventory_levels SET stock = 0 WHERE productid = $1`, [d.productid]);
      await client.query(
        `INSERT INTO inventory_levels (productid, locationid, stock)
         SELECT $1, locationid, $2 FROM locations WHERE is_default
         ON CONFLICT (productid, locationid) DO UPDATE SET stock = EXCLUDED.stock`, [d.productid, d.stock]);
    }
    emit('inventory.updated', { productid: d.productid, stock: r.rows[0].stock });
    res.json({ productid: d.productid, stock: r.rows[0].stock });
  } catch (err) { fail(res, err); }
});

export default router;
