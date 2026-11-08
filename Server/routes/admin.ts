import express, { Request, Response } from 'express';
import { matchedData, validationResult } from 'express-validator';
import { client, withTransaction } from '../data/DB';
import { getConfig } from '../lib/config';
import { CheckoutError, toHttp } from '../lib/errors';
import { advanceOrder, refundOrder, updateReturn } from '../lib/orders';
import requireAdmin, { auditAdmin } from '../middleware/adminAuth';
import adminExtra from './adminExtra';
import adminContent from './adminContent';
import {
  adminArchive, adminCategoryCreate, adminCategoryUpdate, adminAssignCoupon, adminProductCreate, adminShippingRate, adminCouponActive, adminCouponCreate, adminIdParam, adminOrderStatus, adminOrdersQuery,
  adminProductUpdate, adminProductsQuery, adminRefund, adminReturnUpdate, adminReturnsQuery, adminStockAdjust,
} from '../validators/adminValidation';

const router = express.Router();
router.use(requireAdmin);
router.use(auditAdmin);
// Product editing, inbox, customers and exports live in their own file; they share this router's auth + audit.
router.use(adminExtra);
router.use(adminContent);

const bad = (res: Response) => res.status(400).json({ error: 'Validation error' });
const ok = (req: Request) => validationResult(req).isEmpty();
const fail = (res: Response, err: unknown) => {
  const { status, body } = toHttp(err);
  res.status(status).json(body);
};
const paging = (d: { page?: number; limit?: number }) => {
  const limit = d.limit ?? 20;
  const page = d.page ?? 1;
  return { limit, offset: (page - 1) * limit, page };
};

router.get('/me', (req, res) => { res.json({ userID: req.adminId, role: 'admin' }); });

// ---------------------------------------------------------------- dashboard
router.get('/stats', async (_req, res) => {
  try {
    const cfg = getConfig();
    const [revenue, byStatus, recent, low, top, customers, returnsOpen, messagesOpen] = await Promise.all([
      client.query(`SELECT COALESCE(SUM(o.totalamount),0) AS gross,
                           COALESCE(SUM(p.refunded_amount),0) AS refunded,
                           COUNT(*) AS orders
                    FROM orders o JOIN payments p ON p.orderid = o.orderid
                    WHERE o.orderstatus NOT IN ('Failed','Cancelled')`),
      client.query(`SELECT orderstatus AS status, COUNT(*)::int AS count FROM orders GROUP BY 1 ORDER BY 2 DESC`),
      client.query(`SELECT date_trunc('day', createdat)::date AS day, COUNT(*)::int AS orders, COALESCE(SUM(totalamount),0) AS revenue
                    FROM orders WHERE createdat > now() - interval '30 days' AND orderstatus NOT IN ('Failed','Cancelled')
                    GROUP BY 1 ORDER BY 1`),
      client.query(`SELECT productid, title, stock FROM products WHERE stock <= $1 ORDER BY stock, productid LIMIT 20`, [cfg.lowStockThreshold]),
      client.query(`SELECT p.productid, p.title, pp.sold FROM productparams pp JOIN products p ON p.productid = pp.productid
                    ORDER BY pp.sold DESC NULLS LAST LIMIT 5`),
      client.query(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'customer'`),
      client.query(`SELECT COUNT(*)::int AS n FROM return_requests WHERE status IN ('Requested','Approved','Received')`),
      client.query(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE handled_at IS NULL`),
    ]);
    const r = revenue.rows[0];
    res.json({
      revenue: { gross: Number(r.gross), refunded: Number(r.refunded), net: Number(r.gross) - Number(r.refunded), orders: Number(r.orders) },
      ordersByStatus: byStatus.rows,
      last30Days: recent.rows.map(x => ({ day: x.day, orders: x.orders, revenue: Number(x.revenue) })),
      lowStock: low.rows,
      lowStockThreshold: cfg.lowStockThreshold,
      topProducts: top.rows,
      customers: customers.rows[0].n,
      openReturns: returnsOpen.rows[0].n,
      openMessages: messagesOpen.rows[0].n,
    });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------- orders
router.get('/orders', adminOrdersQuery, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const { limit, offset, page } = paging(d);
  const where: string[] = [];
  const args: unknown[] = [];
  if (d.status) { args.push(d.status); where.push(`o.orderstatus = $${args.length}`); }
  if (d.q) {
    args.push(`%${d.q}%`);
    const like = `$${args.length}`;
    const clauses = [`u.email ILIKE ${like}`, `u.username ILIKE ${like}`, `s.trackingnumber ILIKE ${like}`];
    // A purely numeric search also matches the order id exactly.
    if (/^\d{1,9}$/.test(d.q)) { args.push(Number(d.q)); clauses.push(`o.orderid = $${args.length}`); }
    where.push(`(${clauses.join(' OR ')})`);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  try {
    const total = await client.query(
      `SELECT COUNT(*)::int AS n FROM orders o JOIN users u ON u.userid = o.userid
       LEFT JOIN shipping s ON s.orderid = o.orderid ${w}`, args);
    const rows = await client.query(
      `SELECT o.orderid, o.orderstatus, o.totalamount, o.createdat, u.username, u.email,
              p.paymentmethod, p.paymentstatus, p.refunded_amount, s.trackingnumber
       FROM orders o JOIN users u ON u.userid = o.userid
       JOIN payments p ON p.orderid = o.orderid LEFT JOIN shipping s ON s.orderid = o.orderid
       ${w} ORDER BY o.createdat DESC, o.orderid DESC LIMIT ${limit} OFFSET ${offset}`, args);
    res.json({ page, limit, total: total.rows[0].n, orders: rows.rows });
  } catch (err) { fail(res, err); }
});

router.get('/orders/:id', adminIdParam, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const { id } = matchedData(req);
  try {
    const order = await client.query(
      `SELECT o.*, u.username, u.email, u.mobile_number, p.paymentmethod, p.paymentstatus, p.paymentgateway_id,
              p.refunded_amount, s.trackingnumber, s.carrier, s.shippedat, s.deliveredat AS estimated_delivery, s.shippingcost,
              a.addressline1, a.addressline2, a.city, a.state, a.country, a.postalcode
       FROM orders o JOIN users u ON u.userid = o.userid
       JOIN payments p ON p.orderid = o.orderid LEFT JOIN shipping s ON s.orderid = o.orderid
       LEFT JOIN addresses a ON a.addressid = s.addressid WHERE o.orderid = $1`, [id]);
    if (!order.rows[0]) return res.status(404).json({ error: 'Order not found' });
    const [items, history, returns] = await Promise.all([
      client.query(`SELECT oi.productid, pr.title, oi.quantity, COALESCE(oi.unit_price, pr.discount) AS unit_price
                    FROM orderitems oi JOIN products pr ON pr.productid = oi.productid WHERE oi.orderid = $1`, [id]),
      client.query(`SELECT status, note, changed_by, createdat FROM order_status_history WHERE orderid = $1 ORDER BY historyid`, [id]),
      client.query(`SELECT returnid, reason, status, admin_note, createdat FROM return_requests WHERE orderid = $1 ORDER BY returnid`, [id]),
    ]);
    res.json({ order: order.rows[0], items: items.rows, history: history.rows, returns: returns.rows });
  } catch (err) { fail(res, err); }
});

router.patch('/orders/:id/status', adminOrderStatus, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    await advanceOrder(d.id, d.status, { by: req.adminId, note: d.note, trackingnumber: d.trackingnumber, carrier: d.carrier });
    res.json({ message: 'Order updated' });
  } catch (err) { fail(res, err); }
});

router.post('/orders/:id/refund', adminRefund, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    res.json(await refundOrder(d.id, { amount: d.amount, by: req.adminId, note: d.note }));
  } catch (err) { fail(res, err); }
});

// ----------------------------------------------------------------- products
router.get('/products', adminProductsQuery, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const { limit, offset, page } = paging(d);
  const args: unknown[] = [];
  const where: string[] = [];
  if (d.q) { args.push(`%${d.q}%`); where.push(`p.title ILIKE $${args.length}`); }
  if (d.lowStock) { args.push(getConfig().lowStockThreshold); where.push(`p.stock <= $${args.length}`); }
  where.push(d.archived ? `p.archived_at IS NOT NULL` : `p.archived_at IS NULL`);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  try {
    const total = await client.query(`SELECT COUNT(*)::int AS n FROM products p ${w}`, args);
    const rows = await client.query(
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, p.archived_at, COALESCE(pp.sold,0) AS sold
       FROM products p LEFT JOIN productparams pp ON pp.productid = p.productid
       ${w} ORDER BY p.productid LIMIT ${limit} OFFSET ${offset}`, args);
    res.json({ page, limit, total: total.rows[0].n, products: rows.rows });
  } catch (err) { fail(res, err); }
});

router.get('/categories', async (_req, res) => {
  try {
    res.json({ categories: (await client.query(
      `SELECT c.categoryid, c.name, c.maincategory, COUNT(p.productid)::int AS products
       FROM categories c LEFT JOIN products p ON p.categoryid = c.categoryid AND p.archived_at IS NULL
       GROUP BY c.categoryid ORDER BY c.maincategory, c.name`)).rows });
  } catch (err) { fail(res, err); }
});

// Creates a complete, sellable product in one transaction (nothing half-created on failure).
router.post('/products', adminProductCreate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const productid = await withTransaction(async conn => {
      const cat = await conn.query(`SELECT 1 FROM categories WHERE categoryid = $1`, [d.categoryID]);
      if (!cat.rowCount) throw new CheckoutError('NOT_FOUND', 'Category not found');
      const p = await conn.query(
        `INSERT INTO products (title, description, categoryid, price, discount, stock, tags)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING productid`,
        [d.title, d.description, d.categoryID, d.price, d.discount, d.stock, d.tags ?? null]);
      const id: number = p.rows[0].productid;
      let first: number | null = null;
      for (const [i, img] of (d.images as { link: string; alt: string }[]).entries()) {
        const r = await conn.query(
          `INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,$2,$3,$4) RETURNING imageid`,
          [id, img.link, img.alt, i === 0]);
        if (i === 0) first = r.rows[0].imageid;
      }
      await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [id, String(first)]);
      await conn.query(
        `INSERT INTO productparams (productid, issale, isnew, isdiscount) VALUES ($1,$2,$3,$4)`,
        [id, d.isSale ?? false, d.isNew ?? true, Number(d.discount) < Number(d.price)]);
      for (const c of (d.colors ?? []) as { name: string; class: string }[]) {
        await conn.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,$2,$3)`, [id, c.name, c.class]);
      }
      for (const sz of (d.sizes ?? []) as { name: string; inStock?: boolean }[]) {
        await conn.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,$2,$3)`, [id, sz.name, sz.inStock ?? true]);
      }
      return id;
    });
    res.status(201).json({ productid });
  } catch (err) { fail(res, err); }
});

// Archiving hides a product from the store without losing its order history; restoring brings it back.
router.post('/products/:id/archive', adminArchive, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE products SET archived_at = ${d.archived ? 'COALESCE(archived_at, now())' : 'NULL'} WHERE productid = $1 RETURNING productid, archived_at`, [d.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});

const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

router.post('/categories', adminCategoryCreate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO categories (name, maincategory, slug) VALUES ($1,$2,$3) RETURNING categoryid, name, maincategory`,
      [d.name, d.maincategory, slugify(`${d.maincategory}-${d.name}`)]);
    res.status(201).json({ category: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That category already exists' });
    fail(res, err);
  }
});

router.patch('/categories/:id', adminCategoryUpdate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  if (d.name === undefined && d.maincategory === undefined) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const cur = (await client.query(`SELECT name, maincategory FROM categories WHERE categoryid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Category not found' });
    const name = d.name ?? cur.name;
    const main = d.maincategory ?? cur.maincategory;
    const r = await client.query(
      `UPDATE categories SET name = $2, maincategory = $3, slug = $4 WHERE categoryid = $1 RETURNING categoryid, name, maincategory`,
      [d.id, name, main, slugify(`${main}-${name}`)]);
    res.json({ category: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That category already exists' });
    fail(res, err);
  }
});

// A category that still holds products (even archived ones, which keep order history) can't be removed.
router.delete('/categories/:id', adminIdParam, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const { id } = matchedData(req);
  try {
    const used = await client.query(`SELECT COUNT(*)::int AS n FROM products WHERE categoryid = $1`, [id]);
    if (used.rows[0].n > 0) return res.status(409).json({ error: `This category still has ${used.rows[0].n} product(s). Move or archive them first.` });
    const r = await client.query(`DELETE FROM categories WHERE categoryid = $1`, [id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Category not found' });
    res.json({ message: 'Category deleted' });
  } catch (err) { fail(res, err); }
});

router.patch('/products/:id', adminProductUpdate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  for (const f of ['title', 'price', 'discount', 'stock'] as const) {
    if (d[f] !== undefined) { args.push(d[f]); sets.push(`${f} = $${args.length}`); }
  }
  if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE products SET ${sets.join(', ')} WHERE productid = $1 RETURNING productid, title, price, discount, stock`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    // The "% off" badge follows the prices, so it can't go stale after an edit.
    await client.query(`UPDATE productparams SET isdiscount = $2 WHERE productid = $1`, [d.id, Number(r.rows[0].discount) < Number(r.rows[0].price)]);
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});

// Relative stock change (receiving a delivery, shrinkage). Never goes below zero.
router.post('/products/:id/stock', adminStockAdjust, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE products SET stock = stock + $2 WHERE productid = $1 AND stock + $2 >= 0 RETURNING productid, stock`, [d.id, d.delta]);
    if (!r.rows[0]) {
      const exists = await client.query(`SELECT 1 FROM products WHERE productid = $1`, [d.id]);
      if (!exists.rowCount) return res.status(404).json({ error: 'Product not found' });
      throw new CheckoutError('OUT_OF_STOCK', 'Stock cannot go below zero');
    }
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ returns
router.get('/returns', adminReturnsQuery, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const { limit, offset, page } = paging(d);
  const args: unknown[] = [];
  const w = d.status ? (args.push(d.status), `WHERE r.status = $1`) : '';
  try {
    const rows = await client.query(
      `SELECT r.returnid, r.orderid, r.reason, r.status, r.admin_note, r.createdat, u.email, u.username, o.totalamount
       FROM return_requests r JOIN users u ON u.userid = r.userid JOIN orders o ON o.orderid = r.orderid
       ${w} ORDER BY r.createdat DESC LIMIT ${limit} OFFSET ${offset}`, args);
    res.json({ page, limit, returns: rows.rows });
  } catch (err) { fail(res, err); }
});

router.patch('/returns/:id', adminReturnUpdate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    await updateReturn(d.id, d.status, { by: req.adminId, note: d.note });
    res.json({ message: 'Return updated' });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------ coupons
router.get('/coupons', async (_req, res) => {
  try {
    res.json({ coupons: (await client.query(`SELECT * FROM coupons ORDER BY couponid DESC`)).rows });
  } catch (err) { fail(res, err); }
});

router.post('/coupons', adminCouponCreate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO coupons (code, description, discountpercentage, maxdiscountamount, minpurchaseamount,
                            validfrom, validuntil, usage_limit, is_public, free_shipping)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [d.code, d.description ?? null, d.discountpercentage, d.maxdiscountamount ?? null, d.minpurchaseamount ?? null,
        d.validfrom ?? null, d.validuntil ?? null, d.usage_limit ?? null, d.is_public ?? false, d.free_shipping ?? false]);
    res.status(201).json({ coupon: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'Coupon code already exists' });
    fail(res, err);
  }
});

router.patch('/coupons/:id', adminCouponActive, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE coupons SET active = $2 WHERE couponid = $1 RETURNING *`, [d.id, d.active]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Coupon not found' });
    res.json({ coupon: r.rows[0] });
  } catch (err) { fail(res, err); }
});

// Give a private coupon to one customer.
router.post('/coupons/:id/assign', adminAssignCoupon, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    await client.query(`INSERT INTO usercoupons (userid, couponid) VALUES ($1,$2) ON CONFLICT (userid, couponid) DO NOTHING`, [d.userid, d.id]);
    res.json({ message: 'Coupon assigned' });
  } catch (err: any) {
    if (err.code === '23503') return res.status(404).json({ error: 'User or coupon not found' });
    fail(res, err);
  }
});

// ---------------------------------------------------------- shipping rates
router.get('/shipping-rates', async (_req, res) => {
  try {
    res.json({ rates: (await client.query(`SELECT * FROM shipping_rates ORDER BY (country = '*') DESC, country`)).rows });
  } catch (err) { fail(res, err); }
});

// Upserts by country, so editing a rate is the same call as creating one. Use country "*" for the default.
router.post('/shipping-rates', adminShippingRate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO shipping_rates (country, label, rate, free_over) VALUES ($1,$2,$3,$4)
       ON CONFLICT (lower(country)) DO UPDATE SET label = EXCLUDED.label, rate = EXCLUDED.rate, free_over = EXCLUDED.free_over, active = true
       RETURNING *`, [d.country, d.label ?? null, d.rate, d.free_over ?? null]);
    res.status(201).json({ rate: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/shipping-rates/:id', adminCouponActive, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE shipping_rates SET active = $2 WHERE rateid = $1 RETURNING *`, [d.id, d.active]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Rate not found' });
    res.json({ rate: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.delete('/shipping-rates/:id', adminIdParam, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const { id } = matchedData(req);
  try {
    const r = await client.query(`DELETE FROM shipping_rates WHERE rateid = $1`, [id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Rate not found' });
    res.json({ message: 'Rate deleted' });
  } catch (err) { fail(res, err); }
});

export default router;
