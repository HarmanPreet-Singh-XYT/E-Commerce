import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { toHttp } from '../lib/errors';
import { sendCsv } from '../lib/csv';
import { renderProductLabelsPdf } from '../lib/labels';
import { getConfig } from '../lib/config';
import { storeName } from '../lib/store';

/** Locations, stock by location and transfers between them. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const str = (max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'falsy' as const } } } : {}), isString: true as const, trim: true as const, isLength: { options: { min: 1, max } } });
const bool = (opt = true) => ({ in: ['body' as const], ...(opt ? { optional: true as const } : {}), isBoolean: true as const, toBoolean: true as const });

// --------------------------------------------------------------------- locations
router.get('/locations', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT l.locationid, l.name, l.address, l.is_default, l.active,
              COALESCE(SUM(il.stock),0)::int AS units, COUNT(il.productid)::int AS products
       FROM locations l LEFT JOIN inventory_levels il ON il.locationid = l.locationid
       GROUP BY l.locationid ORDER BY l.is_default DESC, l.name`)).rows;
    res.json({ locations: rows });
  } catch (err) { fail(res, err); }
});
router.post('/locations', checkSchema({ name: str(80), address: str(255, true), isDefault: bool(), active: bool() }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the location details' });
  const d = matchedData(req);
  try {
    const r = await withTransaction(async conn => {
      if (d.isDefault) await conn.query(`UPDATE locations SET is_default = false WHERE is_default`);
      return conn.query(`INSERT INTO locations (name, address, is_default, active) VALUES ($1,$2,$3,$4) RETURNING *`,
        [d.name, d.address ?? null, d.isDefault ?? false, d.active ?? true]);
    });
    res.status(201).json({ location: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'A location with that name already exists' });
    fail(res, err);
  }
});
router.patch('/locations/:id', checkSchema({ id, name: str(80, true), address: str(255, true), isDefault: bool(), active: bool() }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the location details' });
  const b = req.body ?? {};
  const lid = matchedData(req).id as number;
  try {
    const out = await withTransaction(async conn => {
      if (b.isDefault === true) await conn.query(`UPDATE locations SET is_default = false WHERE is_default AND locationid <> $1`, [lid]);
      const r = await conn.query(
        `UPDATE locations SET name = COALESCE($2, name), address = CASE WHEN $3 THEN $4 ELSE address END, is_default = COALESCE($5, is_default), active = COALESCE($6, active)
         WHERE locationid = $1 RETURNING *`,
        [lid, b.name ?? null, b.address !== undefined, b.address ?? null, b.isDefault ?? null, b.active ?? null]);
      if (!r.rows[0]) throw Object.assign(new Error('Location not found'), { status: 404 });
      // Never leave the store without a default location.
      if (!r.rows[0].is_default && !(await conn.query(`SELECT 1 FROM locations WHERE is_default`)).rowCount) {
        await conn.query(`UPDATE locations SET is_default = true WHERE locationid = $1`, [lid]);
      }
      return r;
    });
    res.json({ location: out.rows[0] });
  } catch (err: any) {
    if (err.status === 404) return res.status(404).json({ error: 'Location not found' });
    if (err.code === '23505') return res.status(409).json({ error: 'A location with that name already exists' });
    fail(res, err);
  }
});
router.delete('/locations/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const lid = matchedData(req).id as number;
  try {
    const loc = (await client.query(`SELECT is_default FROM locations WHERE locationid = $1`, [lid])).rows[0];
    if (!loc) return res.status(404).json({ error: 'Location not found' });
    if (loc.is_default) return res.status(409).json({ error: 'The default location cannot be deleted. Make another location the default first.' });
    if ((await client.query(`SELECT 1 FROM inventory_levels WHERE locationid = $1 AND stock > 0 LIMIT 1`, [lid])).rowCount) {
      return res.status(409).json({ error: 'Move or transfer the stock out before deleting this location.' });
    }
    await client.query(`DELETE FROM locations WHERE locationid = $1`, [lid]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- stock by location
router.get('/inventory', checkSchema({
  location: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true },
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  low: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const args: unknown[] = [];
  const where: string[] = [`p.archived_at IS NULL`];
  if (d.q) { args.push(`%${d.q}%`); where.push(`(p.title ILIKE $${args.length} OR p.sku ILIKE $${args.length})`); }
  const locFilter = d.location ? `AND il.locationid = ${Number(d.location)}` : '';
  try {
    const rows = (await client.query(
      `SELECT p.productid, p.title, p.sku, p.stock, p.online_store, p.pos_channel,
              COALESCE(json_agg(json_build_object('locationid', il.locationid, 'name', l.name, 'stock', il.stock)
                                ORDER BY l.is_default DESC, l.name) FILTER (WHERE il.locationid IS NOT NULL), '[]') AS levels
       FROM products p
       LEFT JOIN inventory_levels il ON il.productid = p.productid ${locFilter}
       LEFT JOIN locations l ON l.locationid = il.locationid
       WHERE ${where.join(' AND ')}
       GROUP BY p.productid ORDER BY p.title LIMIT 200`, args)).rows;
    res.json({ products: rows, locations: (await client.query(`SELECT locationid, name, is_default FROM locations WHERE active ORDER BY is_default DESC, name`)).rows });
  } catch (err) { fail(res, err); }
});

router.put('/inventory/level', checkSchema({
  productid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  locationid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  stock: { in: ['body'], isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Stock must be a whole number' });
  const d = matchedData(req);
  try {
    const out = await withTransaction(async conn => {
      // Lock the product first, in the same order checkout uses, so concurrent sales and level edits cannot deadlock.
      if (!(await conn.query(`SELECT 1 FROM products WHERE productid = $1 FOR UPDATE`, [d.productid])).rowCount) throw Object.assign(new Error('Product not found'), { status: 404 });
      if (!(await conn.query(`SELECT 1 FROM locations WHERE locationid = $1`, [d.locationid])).rowCount) throw Object.assign(new Error('Location not found'), { status: 404 });
      await conn.query(`INSERT INTO inventory_levels (productid, locationid, stock) VALUES ($1,$2,$3)
                        ON CONFLICT (productid, locationid) DO UPDATE SET stock = EXCLUDED.stock`, [d.productid, d.locationid, d.stock]);
      // The product's aggregate stock is the sum of its locations.
      const sum = (await conn.query(`SELECT COALESCE(SUM(stock),0)::int AS n FROM inventory_levels WHERE productid = $1`, [d.productid])).rows[0].n;
      return conn.query(`UPDATE products SET stock = $2 WHERE productid = $1 RETURNING productid, stock`, [d.productid, sum]);
    });
    res.json({ product: out.rows[0] });
  } catch (err: any) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    fail(res, err);
  }
});

// ---------------------------------------------------------------------- transfers
const transferWithItems = async (transferid: number) => {
  const t = (await client.query(
    `SELECT st.transferid, st.from_location, st.to_location, fl.name AS from_name, tl.name AS to_name, st.status, st.note, st.createdat, st.completedat
     FROM stock_transfers st JOIN locations fl ON fl.locationid = st.from_location JOIN locations tl ON tl.locationid = st.to_location
     WHERE st.transferid = $1`, [transferid])).rows[0];
  if (!t) return null;
  const items = (await client.query(`SELECT sti.productid, p.title, sti.quantity FROM stock_transfer_items sti JOIN products p ON p.productid = sti.productid WHERE sti.transferid = $1 ORDER BY p.title`, [transferid])).rows;
  return { ...t, items };
};
router.get('/transfers', async (_req: Request, res: Response) => {
  try {
    const ids = (await client.query(`SELECT transferid FROM stock_transfers ORDER BY transferid DESC LIMIT 100`)).rows.map(r => r.transferid as number);
    res.json({ transfers: (await Promise.all(ids.map(transferWithItems))).filter(Boolean) });
  } catch (err) { fail(res, err); }
});
router.post('/transfers', checkSchema({
  fromLocationId: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  toLocationId: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  note: str(500, true),
  items: { in: ['body'], isArray: { options: { min: 1, max: 200 } } },
  'items.*.productid': { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  'items.*.quantity': { in: ['body'], isInt: { options: { min: 1, max: 1_000_000 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Choose two locations and at least one product' });
  const d = matchedData(req);
  if (d.fromLocationId === d.toLocationId) return res.status(400).json({ error: 'Choose two different locations' });
  try {
    const transferid = await withTransaction(async conn => {
      const locs = (await conn.query(`SELECT COUNT(*)::int AS n FROM locations WHERE locationid = ANY($1::int[])`, [[d.fromLocationId, d.toLocationId]])).rows[0].n;
      if (locs !== 2) throw Object.assign(new Error('Location not found'), { status: 404 });
      const ids = [...new Set((d.items as { productid: number }[]).map(i => i.productid))];
      if ((await conn.query(`SELECT COUNT(*)::int AS n FROM products WHERE productid = ANY($1::int[]) AND archived_at IS NULL`, [ids])).rows[0].n !== ids.length) {
        throw Object.assign(new Error('A product was not found'), { status: 404 });
      }
      const t = await conn.query(`INSERT INTO stock_transfers (from_location, to_location, note, created_by) VALUES ($1,$2,$3,$4) RETURNING transferid`,
        [d.fromLocationId, d.toLocationId, d.note ?? null, req.adminId ?? null]);
      for (const it of d.items as { productid: number; quantity: number }[]) {
        await conn.query(`INSERT INTO stock_transfer_items (transferid, productid, quantity) VALUES ($1,$2,$3)
                          ON CONFLICT (transferid, productid) DO UPDATE SET quantity = stock_transfer_items.quantity + EXCLUDED.quantity`,
          [t.rows[0].transferid, it.productid, it.quantity]);
      }
      return t.rows[0].transferid;
    });
    res.status(201).json({ transfer: await transferWithItems(transferid) });
  } catch (err: any) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    fail(res, err);
  }
});
router.patch('/transfers/:id/status', checkSchema({ id, status: { in: ['body'], isIn: { options: [['draft', 'ready', 'in_transit', 'completed', 'cancelled']] } } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid status' });
  const d = matchedData(req);
  try {
    await withTransaction(async conn => {
      const t = (await conn.query(`SELECT * FROM stock_transfers WHERE transferid = $1 FOR UPDATE`, [d.id])).rows[0];
      if (!t) throw Object.assign(new Error('Transfer not found'), { status: 404 });
      if (t.status === 'completed' || t.status === 'cancelled') throw Object.assign(new Error('This transfer is closed'), { status: 409 });
      if (d.status === 'completed') {
        const items = (await conn.query(`SELECT productid, quantity FROM stock_transfer_items WHERE transferid = $1`, [d.id])).rows;
        // Move the stock: the source must have it, and the aggregate does not change.
        for (const it of items) {
          const moved = await conn.query(
            `UPDATE inventory_levels SET stock = stock - $3 WHERE productid = $1 AND locationid = $2 AND stock >= $3`,
            [it.productid, t.from_location, it.quantity]);
          if (!moved.rowCount) throw Object.assign(new Error(`Not enough stock at the source location for product ${it.productid}`), { status: 409 });
          await conn.query(
            `INSERT INTO inventory_levels (productid, locationid, stock) VALUES ($1,$2,$3)
             ON CONFLICT (productid, locationid) DO UPDATE SET stock = inventory_levels.stock + EXCLUDED.stock`,
            [it.productid, t.to_location, it.quantity]);
        }
        await conn.query(`UPDATE stock_transfers SET status = 'completed', completedat = now() WHERE transferid = $1`, [d.id]);
      } else {
        await conn.query(`UPDATE stock_transfers SET status = $2 WHERE transferid = $1`, [d.id, d.status]);
      }
    });
    res.json({ transfer: await transferWithItems(d.id) });
  } catch (err: any) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    fail(res, err);
  }
});

// Product labels (SKU / barcode) for a shelf or a stock take.
router.get('/products/:id/labels', checkSchema({
  id,
  count: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 50 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const p = (await client.query(`SELECT title, sku, barcode, discount FROM products WHERE productid = $1 AND archived_at IS NULL`, [d.id])).rows[0];
    if (!p) return res.status(404).json({ error: 'Product not found' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="labels-${d.id}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    renderProductLabelsPdf(
      { title: p.title, sku: p.sku, barcode: p.barcode, price: Number(p.discount), currency: getConfig().currency },
      Number(d.count ?? 12), storeName(),
    ).pipe(res);
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- variant presets
router.get('/variant-presets', async (_req: Request, res: Response) => {
  try {
    res.json({ presets: (await client.query(`SELECT presetid, kind, name, value FROM variant_presets ORDER BY kind, name`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/variant-presets', checkSchema({
  kind: { in: ['body'], isIn: { options: [['color', 'size']] } },
  name: str(50),
  value: str(100, true),
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the preset details' });
  const d = matchedData(req);
  try {
    const r = await client.query(`INSERT INTO variant_presets (kind, name, value) VALUES ($1,$2,$3) RETURNING presetid, kind, name, value`, [d.kind, d.name, d.value ?? null]);
    res.status(201).json({ preset: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That preset already exists' });
    fail(res, err);
  }
});
router.delete('/variant-presets/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM variant_presets WHERE presetid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Preset not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.get('/inventory/export.csv', async (_req: Request, res: Response) => {
  try {
    const { rows } = await client.query(
      `SELECT p.productid, p.title, p.sku, p.stock, l.name AS location, il.stock AS location_stock
       FROM products p LEFT JOIN inventory_levels il ON il.productid = p.productid LEFT JOIN locations l ON l.locationid = il.locationid
       WHERE p.archived_at IS NULL ORDER BY p.title, l.name`);
    sendCsv(res, 'inventory', ['product_id', 'title', 'sku', 'total_stock', 'location', 'location_stock'], rows.map(r => [r.productid, r.title, r.sku ?? '', r.stock, r.location ?? '', r.location_stock ?? '']));
  } catch (err) { fail(res, err); }
});

export default router;
