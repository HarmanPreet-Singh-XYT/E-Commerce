import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';

/** Admin management of brands and collections. Mounted inside the admin router (admin role + audit log already apply). */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
export const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
const name = (opt = false) => ({ in: ['body' as const], ...(opt ? { optional: true as const } : {}), isString: true as const, trim: true as const, isLength: { options: { min: 2, max: 80 } }, errorMessage: 'Name must be 2 to 80 characters' });
const description = { in: ['body' as const], optional: { options: { values: 'null' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 1000 } } };
const flag = { in: ['body' as const], optional: true as const, isBoolean: true as const, toBoolean: true as const };

const uniqueSlug = async (table: 'brands' | 'collections', base: string, exceptId?: number): Promise<string> => {
  const root = slugify(base) || 'item';
  const key = table === 'brands' ? 'brandid' : 'collectionid';
  for (let n = 0; ; n++) {
    const slug = n === 0 ? root : `${root}-${n + 1}`;
    if (!(await client.query(`SELECT 1 FROM ${table} WHERE lower(slug) = $1 AND ${key} <> $2`, [slug, exceptId ?? 0])).rowCount) return slug;
  }
};

// ---------------------------------------------------------------- brands
router.get('/brands', async (_req, res) => {
  try {
    res.json({ brands: (await client.query(
      `SELECT b.brandid, b.name, b.slug, b.description, b.featured, COUNT(p.productid)::int AS products
       FROM brands b LEFT JOIN products p ON p.brandid = b.brandid GROUP BY b.brandid ORDER BY b.name`)).rows });
  } catch (err) { fail(res, err); }
});
router.post('/brands', checkSchema({ name: name(), description, featured: flag }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if ((await client.query(`SELECT 1 FROM brands WHERE lower(name) = lower($1)`, [d.name])).rowCount) return res.status(409).json({ error: 'A brand with that name already exists' });
    const r = await client.query(`INSERT INTO brands (name, slug, description, featured) VALUES ($1,$2,$3,$4) RETURNING *`, [d.name, await uniqueSlug('brands', d.name), d.description ?? null, d.featured ?? false]);
    res.status(201).json({ brand: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.patch('/brands/:id', checkSchema({ id, name: name(true), description, featured: flag }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    if (d.name && (await client.query(`SELECT 1 FROM brands WHERE lower(name) = lower($1) AND brandid <> $2`, [d.name, d.id])).rowCount) return res.status(409).json({ error: 'A brand with that name already exists' });
    const r = await client.query(
      `UPDATE brands SET name = COALESCE($2, name), description = CASE WHEN $3 THEN $4 ELSE description END, featured = COALESCE($5, featured) WHERE brandid = $1 RETURNING *`,
      [d.id, d.name ?? null, req.body?.description !== undefined, d.description ?? null, d.featured ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Brand not found' });
    res.json({ brand: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/brands/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    // Products keep existing; they just lose the brand (ON DELETE SET NULL).
    const r = await client.query(`DELETE FROM brands WHERE brandid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Brand not found' });
    res.json({ message: 'Deleted' });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- collections
router.get('/collections', async (_req, res) => {
  try {
    res.json({ collections: (await client.query(
      `SELECT c.collectionid, c.name, c.slug, c.description, c.active, COUNT(cp.productid)::int AS products,
              COALESCE(array_agg(cp.productid ORDER BY cp.productid) FILTER (WHERE cp.productid IS NOT NULL), '{}') AS product_ids
       FROM collections c LEFT JOIN collection_products cp ON cp.collectionid = c.collectionid GROUP BY c.collectionid ORDER BY c.name`)).rows });
  } catch (err) { fail(res, err); }
});
router.get('/collections/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const c = (await client.query(`SELECT collectionid, name, slug, description, active FROM collections WHERE collectionid = $1`, [matchedData(req).id])).rows[0];
    if (!c) return res.status(404).json({ error: 'Collection not found' });
    const products = (await client.query(`SELECT p.productid, p.title FROM collection_products cp JOIN products p ON p.productid = cp.productid WHERE cp.collectionid = $1 ORDER BY p.productid`, [c.collectionid])).rows;
    res.json({ collection: c, products });
  } catch (err) { fail(res, err); }
});
router.post('/collections', checkSchema({ name: name(), description, active: flag }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(`INSERT INTO collections (name, slug, description, active) VALUES ($1,$2,$3,$4) RETURNING *`, [d.name, await uniqueSlug('collections', d.name), d.description ?? null, d.active ?? true]);
    res.status(201).json({ collection: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.patch('/collections/:id', checkSchema({ id, name: name(true), description, active: flag }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE collections SET name = COALESCE($2, name), description = CASE WHEN $3 THEN $4 ELSE description END, active = COALESCE($5, active) WHERE collectionid = $1 RETURNING *`,
      [d.id, d.name ?? null, req.body?.description !== undefined, d.description ?? null, d.active ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Collection not found' });
    res.json({ collection: r.rows[0] });
  } catch (err) { fail(res, err); }
});
router.delete('/collections/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try {
    const r = await client.query(`DELETE FROM collections WHERE collectionid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Collection not found' });
    res.json({ message: 'Deleted' });
  } catch (err) { fail(res, err); }
});
// Replaces the collection's products with exactly this list.
router.put('/collections/:id/products', checkSchema({
  id, productIDs: { in: ['body'], isArray: { options: { max: 500 } } },
  'productIDs.*': { isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  const ids = [...new Set(d.productIDs as number[])];
  try {
    await withTransaction(async conn => {
      if (!(await conn.query(`SELECT 1 FROM collections WHERE collectionid = $1`, [d.id])).rowCount) throw new CheckoutError('NOT_FOUND', 'Collection not found');
      const found = (await conn.query(`SELECT productid FROM products WHERE productid = ANY($1::int[])`, [ids])).rows.map(r => r.productid as number);
      if (found.length !== ids.length) throw new CheckoutError('NOT_FOUND', `Product ${ids.find(i => !found.includes(i))} not found`);
      await conn.query(`DELETE FROM collection_products WHERE collectionid = $1`, [d.id]);
      if (ids.length) await conn.query(`INSERT INTO collection_products (collectionid, productid) SELECT $1, UNNEST($2::int[])`, [d.id, ids]);
    });
    res.json({ message: 'Saved', products: ids.length });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- search insights
router.get('/search-insights', checkSchema({ days: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 365 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const days = matchedData(req).days ?? 30;
  try {
    const [totals, none, top] = await Promise.all([
      client.query(`SELECT COUNT(*)::int AS searches, COUNT(*) FILTER (WHERE results = 0)::int AS empty, COUNT(DISTINCT term)::int AS terms FROM search_log WHERE createdat > now() - make_interval(days => $1)`, [days]),
      client.query(`SELECT term, COUNT(*)::int AS searches, MAX(createdat) AS last_seen FROM search_log WHERE results = 0 AND createdat > now() - make_interval(days => $1) GROUP BY term ORDER BY searches DESC, last_seen DESC LIMIT 50`, [days]),
      client.query(`SELECT term, COUNT(*)::int AS searches, MAX(results)::int AS results FROM search_log WHERE createdat > now() - make_interval(days => $1) GROUP BY term ORDER BY searches DESC LIMIT 20`, [days]),
    ]);
    res.json({ days, ...totals.rows[0], noResults: none.rows, top: top.rows });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- newsletter
router.get('/newsletter', async (_req, res) => {
  try {
    const rows = (await client.query(`SELECT subscriberid, email, subscribed_at, unsubscribed_at, status, confirmed_at FROM newsletter_subscribers ORDER BY subscriberid DESC LIMIT 1000`)).rows;
    res.json({ active: rows.filter(r => !r.unsubscribed_at && r.status === 'confirmed').length, subscribers: rows });
  } catch (err) { fail(res, err); }
});

export default router;
