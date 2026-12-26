import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { getConfig } from '../lib/config';
import { CheckoutError, toHttp } from '../lib/errors';
import { advanceOrder, refundOrder, updateReturn } from '../lib/orders';
import requireAdmin, { auditAdmin } from '../middleware/adminAuth';
import { orderShipments } from '../lib/fulfilment';
import adminExtra from './adminExtra';
import adminContent from './adminContent';
import adminMarketplace from './adminMarketplace';
import adminCatalog from './adminCatalog';
import adminFinance from './adminFinance';
import adminConsignments from './adminConsignments';
import adminInventory from './adminInventory';
import adminQuotes from './adminQuotes';
import adminInvoices from './adminInvoices';
import adminVendors from './adminVendors';
import adminSettlements from './adminSettlements';
import adminStaff from './adminStaff';
import adminAffiliates from './adminAffiliates';
import adminLoyalty from './adminLoyalty';
import adminCampaigns from './adminCampaigns';
import adminEmailCampaigns from './adminEmailCampaigns';
import adminTax from './adminTax';
import adminDrafts from './adminDrafts';
import adminIntegrations from './adminIntegrations';
import adminOrderEditing from './adminOrderEditing';
import adminRisk from './adminRisk';
import { adminRouter as adminRedirects } from './redirects';
import adminAnalytics from './adminAnalytics';
import adminRiders from './adminRiders';
import adminPos from './adminPos';
import adminNotifications from './adminNotifications';
import adminAi from './adminAi';
import adminChannels from './adminChannels';
import { productEditing } from './productEditing';
import {
  adminArchive, adminCategoryCreate, adminCategoryUpdate, adminAssignCoupon, adminProductCreate, adminShippingRate, adminCouponActive, adminCouponCreate, adminIdParam, adminOrderStatus, adminOrdersQuery,
  adminProductUpdate, adminProductsQuery, adminRefund, adminReturnUpdate, adminReturnsQuery, adminStockAdjust,
} from '../validators/adminValidation';

const router = express.Router();
router.use(requireAdmin);
router.use(auditAdmin);
// Product editing, inbox, customers and exports live in their own file; they share this router's auth + audit.
router.use(adminExtra);
router.use(productEditing(false));
router.use(adminMarketplace);
router.use(adminContent);
router.use(adminCatalog);
router.use(adminFinance);
router.use(adminConsignments);
router.use(adminInventory);
router.use(adminQuotes);
router.use(adminInvoices);
router.use(adminVendors);
router.use(adminSettlements);
router.use(adminStaff);
router.use(adminAffiliates);
router.use(adminLoyalty);
router.use(adminCampaigns);
router.use(adminEmailCampaigns);
router.use(adminTax);
router.use(adminDrafts);
router.use(adminIntegrations);
router.use(adminOrderEditing);
router.use(adminRisk);
router.use(adminRedirects);
router.use(adminAnalytics);
router.use(adminRiders);
router.use(adminPos);
router.use(adminNotifications);
router.use(adminAi);
router.use(adminChannels);

const bad = (res: Response) => res.status(400).json({ error: 'Validation error' });
const ok = (req: Request) => validationResult(req).isEmpty();
const fail = (res: Response, err: unknown) => {
  const { status, body } = toHttp(err);
  res.status(status).json(body);
};
const paging = (d: { page?: number; limit?: number }) => {
  const limit = Math.min(100, Math.max(1, d.limit ?? 20));
  const page = Math.min(1_000_000, Math.max(1, d.page ?? 1));
  return { limit, offset: (page - 1) * limit, page };
};

router.get('/me', async (req, res) => {
  let posAccess = true;
  if (req.adminRole === 'support') {
    const staff = (await client.query(`SELECT pos_access FROM staff_members WHERE userid = $1 AND active`, [req.userId])).rows[0];
    posAccess = staff?.pos_access === true;
  }
  res.json({ userID: req.adminId, role: req.adminRole ?? 'admin', posAccess });
});

// ---------------------------------------------------------------- dashboard
router.get('/stats', async (_req, res) => {
  try {
    const cfg = getConfig();
    const [revenue, byStatus, recent, low, top, customers, returnsOpen, messagesOpen, sellersPending] = await Promise.all([
      client.query(`SELECT COALESCE(SUM(o.totalamount),0) AS gross,
                           COALESCE(SUM(GREATEST(p.refunded_amount - COALESCE(p.item_refunded,0), 0)),0) AS refunded,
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
      client.query(`SELECT COUNT(*)::int AS n FROM users WHERE NOT is_guest AND deleted_at IS NULL`), // same people the Customers page lists
      client.query(`SELECT COUNT(*)::int AS n FROM return_requests WHERE status IN ('Requested','Approved','Received')`),
      client.query(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE handled_at IS NULL`),
      client.query(`SELECT COUNT(*)::int AS n FROM sellers WHERE status = 'pending'`),
    ]);
    const r = revenue.rows[0];
    const lastOrderAt = (await client.query(`SELECT max(createdat) AS at FROM orders WHERE orderstatus NOT IN ('Failed','Cancelled')`)).rows[0].at;
    res.json({
      lastOrderAt,
      revenue: { gross: Number(r.gross), refunded: Number(r.refunded), net: Number(r.gross) - Number(r.refunded), orders: Number(r.orders) },
      pendingSellers: sellersPending.rows[0].n,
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

/** One search box for the header: a few matching orders, customers and products. */
router.get('/find', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  // One letter would match nearly everything; a short order number is still a precise lookup.
  if (q.length < 2 && !/^\d$/.test(q)) return res.json({ orders: [], customers: [], products: [] });
  const like = `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`;
  const id = /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : null;
  try {
    const [orders, customers, products] = await Promise.all([
      client.query(
        `SELECT o.orderid, o.totalamount, o.orderstatus, u.username FROM orders o JOIN users u ON u.userid = o.userid
         WHERE ($2::int IS NOT NULL AND o.orderid = $2) OR u.email ILIKE $1 OR u.username ILIKE $1
         ORDER BY o.createdat DESC LIMIT 5`, [like, id]),
      client.query(
        `SELECT userid, username, email FROM users WHERE NOT is_guest AND deleted_at IS NULL AND (username ILIKE $1 OR email ILIKE $1) ORDER BY userid DESC LIMIT 5`, [like]),
      client.query(
        `SELECT productid, title, stock FROM products WHERE archived_at IS NULL AND title ILIKE $1 ORDER BY productid DESC LIMIT 5`, [like]),
    ]);
    res.json({ orders: orders.rows, customers: customers.rows, products: products.rows });
  } catch (err) { fail(res, err); }
});

/** What is waiting for a person: the numbers behind the header bell. */
router.get('/attention', async (_req, res) => {
  const one = async (sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows[0].n as number;
  try {
    const [newOrders, returns, messages, riders, sellers, access, lowStock] = await Promise.all([
      one(`SELECT COUNT(*)::int AS n FROM orders WHERE orderstatus = 'Confirmed'`),
      one(`SELECT COUNT(*)::int AS n FROM return_requests WHERE status = 'Requested'`),
      one(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE handled_at IS NULL`),
      one(`SELECT COUNT(*)::int AS n FROM riders WHERE status = 'pending'`),
      one(`SELECT COUNT(*)::int AS n FROM sellers WHERE status = 'pending'`),
      one(`SELECT COUNT(*)::int AS n FROM seller_access_requests WHERE status = 'pending'`),
      one(`SELECT COUNT(*)::int AS n FROM products WHERE archived_at IS NULL AND stock <= $1`, [getConfig().lowStockThreshold]),
    ]);
    const items = [
      { key: 'orders', label: 'Orders to process', count: newOrders, href: '/admin/orders?status=Confirmed' },
      { key: 'returns', label: 'Return requests', count: returns, href: '/admin/returns' },
      { key: 'messages', label: 'Unanswered messages', count: messages, href: '/admin/messages' },
      { key: 'riders', label: 'Rider applications', count: riders, href: '/admin/riders' },
      { key: 'sellers', label: 'Seller applications', count: sellers, href: '/admin/sellers' },
      { key: 'access', label: 'Seller access requests', count: access, href: '/admin/access-requests' },
      { key: 'stock', label: 'Products low on stock', count: lowStock, href: '/admin/products' },
    ].filter(i => i.count > 0);
    res.json({ total: items.reduce((n, i) => n + (i.key === 'stock' ? 0 : i.count), 0), items });
  } catch (err) { fail(res, err); }
});

/** The dashboard for a chosen window: this period against the one before it, a gap-free daily series, and what sold. */
router.get('/stats/overview', async (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const live = `o.orderstatus NOT IN ('Failed','Cancelled')`;
  try {
    const period = async (from: string, to: string) => {
      const r = (await client.query(
        `SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.totalamount),0) AS revenue,
                COUNT(DISTINCT o.userid)::int AS buyers
         FROM orders o WHERE ${live} AND o.createdat >= ${from} AND o.createdat < ${to}`)).rows[0];
      const fresh = (await client.query(
        `SELECT COUNT(*)::int AS n FROM users WHERE NOT is_guest AND deleted_at IS NULL AND createdat >= ${from} AND createdat < ${to}`)).rows[0].n;
      return { orders: r.orders, revenue: Number(r.revenue), buyers: r.buyers, newCustomers: fresh, average: r.orders ? Number(r.revenue) / r.orders : 0 };
    };
    const now = `now()`;
    const startThis = `now() - interval '${days} days'`;
    const startPrev = `now() - interval '${days * 2} days'`;
    const [current, previous, daily, byStatus, byMethod, top, recent] = await Promise.all([
      period(startThis, now), period(startPrev, startThis),
      client.query(
        `SELECT d::date AS day, COALESCE(x.orders,0)::int AS orders, COALESCE(x.revenue,0) AS revenue
         FROM generate_series((now() - interval '${days - 1} days')::date, now()::date, interval '1 day') d
         LEFT JOIN (SELECT date_trunc('day', createdat)::date AS day, COUNT(*) AS orders, SUM(totalamount) AS revenue
                    FROM orders o WHERE ${live} AND createdat >= now() - interval '${days} days' GROUP BY 1) x ON x.day = d::date
         ORDER BY d`),
      client.query(`SELECT orderstatus AS status, COUNT(*)::int AS count FROM orders WHERE createdat >= now() - interval '${days} days' GROUP BY 1 ORDER BY 2 DESC`),
      client.query(
        `SELECT p.paymentmethod AS method, COUNT(*)::int AS count FROM orders o JOIN payments p ON p.orderid = o.orderid
         WHERE ${live} AND o.createdat >= now() - interval '${days} days' GROUP BY 1 ORDER BY 2 DESC`),
      client.query(
        `SELECT pr.productid, pr.title, SUM(oi.quantity)::int AS units
         FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid JOIN products pr ON pr.productid = oi.productid
         WHERE ${live} AND o.createdat >= now() - interval '${days} days'
         GROUP BY pr.productid, pr.title ORDER BY units DESC, pr.productid LIMIT 5`),
      client.query(
        `SELECT o.orderid, o.totalamount, o.orderstatus, o.createdat, u.username, p.paymentmethod,
                (SELECT pr.title FROM orderitems oi JOIN products pr ON pr.productid = oi.productid WHERE oi.orderid = o.orderid ORDER BY oi.orderitemid LIMIT 1) AS title,
                (SELECT COUNT(*)::int FROM orderitems oi WHERE oi.orderid = o.orderid) AS items,
                (SELECT i.imglink FROM orderitems oi JOIN productimages i ON i.productid = oi.productid AND i.isprimary WHERE oi.orderid = o.orderid ORDER BY oi.orderitemid LIMIT 1) AS imglink
         FROM orders o JOIN users u ON u.userid = o.userid LEFT JOIN payments p ON p.orderid = o.orderid
         ORDER BY o.createdat DESC LIMIT 8`),
    ]);
    res.json({
      days, current, previous,
      daily: daily.rows.map(r => ({ day: r.day, orders: r.orders, revenue: Number(r.revenue) })),
      byStatus: byStatus.rows, byMethod: byMethod.rows, topProducts: top.rows, recentOrders: recent.rows,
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
              p.refunded_amount, p.amount AS paid_amount, s.trackingnumber, s.carrier, s.shippedat, s.deliveredat AS estimated_delivery, s.shippingcost,
              a.addressline1, a.addressline2, a.city, a.state, a.country, a.postalcode
       FROM orders o JOIN users u ON u.userid = o.userid
       JOIN payments p ON p.orderid = o.orderid LEFT JOIN shipping s ON s.orderid = o.orderid
       LEFT JOIN addresses a ON a.addressid = s.addressid WHERE o.orderid = $1`, [id]);
    if (!order.rows[0]) return res.status(404).json({ error: 'Order not found' });
    const [items, history, returns, consignments] = await Promise.all([
      client.query(`SELECT oi.productid, pr.title, oi.quantity, COALESCE(oi.unit_price, pr.discount) AS unit_price
                    FROM orderitems oi JOIN products pr ON pr.productid = oi.productid WHERE oi.orderid = $1`, [id]),
      client.query(`SELECT historyid, status, note, changed_by, internal, createdat FROM order_status_history WHERE orderid = $1 ORDER BY historyid`, [id]),
      client.query(`SELECT returnid, reason, status, admin_note, createdat FROM return_requests WHERE orderid = $1 ORDER BY returnid`, [id]),
      client.query(
        `SELECT c.consignmentid, c.seller_id, s.company_name AS seller, c.carrier, c.trackingnumber, c.status, c.createdat,
                COALESCE(json_agg(json_build_object('orderitemid', ci.orderitemid, 'title', pr.title, 'quantity', oi.quantity) ORDER BY ci.orderitemid)
                         FILTER (WHERE ci.orderitemid IS NOT NULL), '[]') AS items
         FROM consignments c
         LEFT JOIN sellers s ON s.seller_id = c.seller_id
         LEFT JOIN consignment_items ci ON ci.consignmentid = c.consignmentid
         LEFT JOIN orderitems oi ON oi.orderitemid = ci.orderitemid
         LEFT JOIN products pr ON pr.productid = oi.productid
         WHERE c.orderid = $1 GROUP BY c.consignmentid, s.company_name ORDER BY c.consignmentid`, [id]),
    ]);
    const delivery = (await client.query(
      `SELECT a.assignmentid, a.status, a.cash_due, a.cash_collected, a.note, a.delivered_at, u.username AS rider, r.phone, r.vehicle
       FROM delivery_assignments a JOIN riders r ON r.riderid = a.rider_id JOIN users u ON u.userid = r.userid WHERE a.orderid = $1`, [id])).rows[0] ?? null;
    res.json({ order: order.rows[0], delivery, items: items.rows, shipments: await orderShipments(id), history: history.rows, returns: returns.rows, consignments: consignments.rows });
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
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, p.archived_at, COALESCE(pp.sold,0) AS sold, c.name AS category,
              (SELECT i.imglink FROM productimages i WHERE i.productid = p.productid AND i.isprimary LIMIT 1) AS imglink
       FROM products p LEFT JOIN productparams pp ON pp.productid = p.productid LEFT JOIN categories c ON c.categoryid = p.categoryid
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


// ------------------------------------------------------------------ returns
router.get('/returns', adminReturnsQuery, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const { limit, offset, page } = paging(d);
  const args: unknown[] = [];
  const w = d.status ? (args.push(d.status), `WHERE r.status = $1`) : '';
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM return_requests r ${w}`, args)).rows[0].n;
    const rows = await client.query(
      `SELECT r.returnid, r.orderid, r.reason, r.status, r.admin_note, r.createdat, u.email, u.username, o.totalamount,
              (SELECT json_agg(json_build_object('seller', s.company_name, 'decision', n.decision, 'note', n.note) ORDER BY n.createdat)
               FROM return_seller_notes n JOIN sellers s ON s.seller_id = n.seller_id WHERE n.returnid = r.returnid) AS seller_notes,
              (SELECT COUNT(DISTINCT oi.seller_id)::int FROM orderitems oi WHERE oi.orderid = r.orderid AND oi.seller_id IS NOT NULL) AS sellers
       FROM return_requests r JOIN users u ON u.userid = r.userid JOIN orders o ON o.orderid = r.orderid
       ${w} ORDER BY r.createdat DESC LIMIT ${limit} OFFSET ${offset}`, args);
    res.json({ page, limit, total, returns: rows.rows });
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
    res.json({ coupons: (await client.query(`SELECT c.*, (SELECT COUNT(*)::int FROM usercoupons uc WHERE uc.couponid = c.couponid) AS holders FROM coupons c ORDER BY c.couponid DESC LIMIT 1000`)).rows });
  } catch (err) { fail(res, err); }
});

router.post('/coupons', adminCouponCreate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  if (d.validfrom && d.validuntil && new Date(d.validfrom).getTime() > new Date(d.validuntil).getTime()) {
    return res.status(400).json({ error: 'The end date is before the start date.' });
  }
  try {
    const type = (d.discounttype as string | undefined) ?? 'percentage';
    const freeShip = d.free_shipping ?? (type === 'free_shipping');
    const r = await client.query(
      `INSERT INTO coupons (code, description, discountpercentage, maxdiscountamount, minpurchaseamount,
                            validfrom, validuntil, usage_limit, is_public, free_shipping, discounttype, discountamount, label)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [d.code, d.description ?? null, d.discountpercentage ?? 0, d.maxdiscountamount ?? null, d.minpurchaseamount ?? null,
        d.validfrom ?? null, d.validuntil ?? null, d.usage_limit ?? null, d.is_public ?? false, freeShip,
        type, d.discountamount ?? null, d.label ?? null]);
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

// ---------------------------------------------------------- delivery services (tiers)
// A country with services uses these instead of the single shipping_rates row. Countries without services keep the
// old single-rate behaviour, so adding this never changes an existing zone's prices.
const serviceBody = {
  country: { in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min: 2, max: 56 } } },
  name: { in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min: 2, max: 60 } } },
  rate: { in: ['body' as const], isFloat: { options: { min: 0, max: 100_000 } }, toFloat: true as const },
  minDays: { in: ['body' as const], optional: true as const, isInt: { options: { min: 0, max: 365 } }, toInt: true as const },
  maxDays: { in: ['body' as const], optional: true as const, isInt: { options: { min: 0, max: 365 } }, toInt: true as const },
  freeOver: { in: ['body' as const], optional: { options: { values: 'null' as const } }, isFloat: { options: { min: 0, max: 10_000_000 } }, toFloat: true as const },
  active: { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const },
  sortOrder: { in: ['body' as const], optional: true as const, isInt: { options: { min: -1000, max: 1000 } }, toInt: true as const },
};
router.get('/shipping-services', async (_req, res) => {
  try {
    res.json({ services: (await client.query(`SELECT serviceid, country, name, rate, min_days, max_days, free_over, active, sort_order FROM shipping_services ORDER BY lower(country), sort_order, serviceid`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/shipping-services', checkSchema(serviceBody), async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const maxDays = d.maxDays ?? d.minDays ?? 1;
  const minDays = Math.min(d.minDays ?? 1, maxDays);
  try {
    const r = await client.query(
      `INSERT INTO shipping_services (country, name, rate, min_days, max_days, free_over, active, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [d.country.toUpperCase(), d.name, d.rate, minDays, maxDays, d.freeOver ?? null, d.active ?? true, d.sortOrder ?? 0]);
    res.status(201).json({ service: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That country already has a service with this name' });
    fail(res, err);
  }
});
router.patch('/shipping-services/:id', checkSchema({
  id: { in: ['params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
  // Keep each field's own optional rule (freeOver allows an explicit null to clear the threshold).
  ...Object.fromEntries(Object.entries(serviceBody).map(([k, v]) => [k, { ...v, optional: (v as { optional?: unknown }).optional ?? true }])),
}), async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE shipping_services SET country = COALESCE($2, country), name = COALESCE($3, name), rate = COALESCE($4, rate),
              min_days = COALESCE($5, min_days), max_days = COALESCE($6, max_days),
              free_over = CASE WHEN $7 THEN $8::numeric ELSE free_over END,
              active = COALESCE($9, active), sort_order = COALESCE($10, sort_order)
       WHERE serviceid = $1 RETURNING *`,
      [d.id, d.country?.toUpperCase() ?? null, d.name ?? null, d.rate ?? null, d.minDays ?? null, d.maxDays ?? null,
        'freeOver' in req.body, d.freeOver ?? null, d.active ?? null, d.sortOrder ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Service not found' });
    res.json({ service: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That country already has a service with this name' });
    fail(res, err);
  }
});
router.delete('/shipping-services/:id', adminIdParam, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const { id } = matchedData(req);
  try {
    const r = await client.query(`DELETE FROM shipping_services WHERE serviceid = $1`, [id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Service not found' });
    res.json({ message: 'Service deleted' });
  } catch (err) { fail(res, err); }
});

export default router;
