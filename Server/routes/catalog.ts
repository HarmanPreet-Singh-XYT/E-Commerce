import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { getConfig } from '../lib/config';
import { servicesForCountry } from '../lib/shipping';
import { enrichProducts } from './siteData';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { bandBounds, buildFacets, readFilters, type Scope } from '../lib/facets';

/** Brands and collections as the shop shows them. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const slugParam = checkSchema({ slug: { in: ['params'], isString: true, trim: true, matches: { options: /^[a-z0-9-]{1,90}$/ } } });

const LIST = `SELECT products.productid, products.title, categories.name AS category, b.name AS brand, products.price, products.discount, products.stock,
              productparams.stars, productparams.isnew, productparams.issale, productparams.isdiscount
              FROM products
              LEFT JOIN categories ON products.categoryid = categories.categoryid
              INNER JOIN productparams ON products.productid = productparams.productid
              LEFT JOIN brands b ON b.brandid = products.brandid`;

router.get('/brands', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT b.brandid, b.name, b.slug, b.description, b.featured, COUNT(p.productid)::int AS products
       FROM brands b LEFT JOIN products p ON p.brandid = b.brandid AND p.archived_at IS NULL AND p.online_store
       GROUP BY b.brandid ORDER BY b.featured DESC, b.name`)).rows;
    res.set('Cache-Control', 'public, max-age=60').json({ brands: rows });
  } catch (err) { fail(res, err); }
});

router.get('/brands/:slug/products', slugParam, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    const brand = (await client.query(`SELECT brandid, name, slug, description FROM brands WHERE lower(slug) = $1`, [matchedData(req).slug])).rows[0];
    if (!brand) return res.status(404).json({ error: 'Brand not found' });
    const rows = (await client.query(`${LIST} WHERE products.archived_at IS NULL AND products.online_store AND products.brandid = $1 ORDER BY products.productid DESC`, [brand.brandid])).rows;
    res.json({ brand, products: await enrichProducts(rows) });
  } catch (err) { fail(res, err); }
});

router.get('/collections', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT c.collectionid, c.name, c.slug, c.description, COUNT(p.productid)::int AS products
       FROM collections c LEFT JOIN collection_products cp ON cp.collectionid = c.collectionid
       LEFT JOIN products p ON p.productid = cp.productid AND p.archived_at IS NULL AND p.online_store
       WHERE c.active GROUP BY c.collectionid ORDER BY c.name`)).rows;
    res.set('Cache-Control', 'public, max-age=60').json({ collections: rows });
  } catch (err) { fail(res, err); }
});

router.get('/collections/:slug/products', slugParam, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    const col = (await client.query(`SELECT collectionid, name, slug, description FROM collections WHERE lower(slug) = $1 AND active`, [matchedData(req).slug])).rows[0];
    if (!col) return res.status(404).json({ error: 'Collection not found' });
    const rows = (await client.query(
      `${LIST} JOIN collection_products cp ON cp.productid = products.productid
       WHERE products.archived_at IS NULL AND products.online_store AND cp.collectionid = $1 ORDER BY products.productid DESC`, [col.collectionid])).rows;
    res.json({ collection: col, products: await enrichProducts(rows) });
  } catch (err) { fail(res, err); }
});

/**
 * Compare up to four products side by side. Ids come from the shopper's browser, so they are parsed strictly and
 * every product is re-read from the catalogue (archived/removed ones simply drop out).
 */
router.get('/compare', keyedLimiter(120, 60, req => clientIp(req), 'Please slow down.'), async (req: Request, res: Response) => {
  const raw = typeof req.query.ids === 'string' ? req.query.ids : '';
  // Accept a few extra ids (the browser caps at four) so an archived one does not shrink the table: take the first
  // four products that still exist. The upper bound keeps the query cheap.
  const ids = [...new Set(raw.split(',').map(s => Number(s.trim())).filter(n => Number.isInteger(n) && n > 0))].slice(0, 20);
  if (ids.length === 0) return res.status(400).json({ error: 'Choose at least one product to compare' });
  try {
    const { rows } = await client.query(
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, COALESCE(pp.stars, 0) AS stars,
              b.name AS brand, c.name AS category, i.imglink, i.imgalt,
              (SELECT COUNT(*)::int FROM reviews r WHERE r.productid = p.productid) AS reviews,
              (SELECT json_agg(json_build_object('group', s.group_name, 'label', s.label, 'value', s.value) ORDER BY s.sort_order, s.specid)
                 FROM product_specs s WHERE s.productid = p.productid) AS specs
       FROM products p
       LEFT JOIN productparams pp ON pp.productid = p.productid
       LEFT JOIN brands b ON b.brandid = p.brandid
       LEFT JOIN categories c ON c.categoryid = p.categoryid
       LEFT JOIN productimages i ON i.productid = p.productid AND i.isprimary
       WHERE p.productid = ANY($1::int[]) AND p.archived_at IS NULL AND p.online_store`, [ids]);
    // Keep the order the shopper chose, and fill the table with the first four that are still available.
    const byId = new Map(rows.map((r: any) => [r.productid, r]));
    const products = ids.map(id => byId.get(id)).filter(Boolean).slice(0, 4);
    const kept = new Set(products.map((p: any) => p.productid));
    res.set('Cache-Control', 'no-store').json({ products, dropped: ids.filter(id => !kept.has(id)) });
  } catch (err) { fail(res, err); }
});

/**
 * Delivery services for a destination country, priced for this basket. Public (no account needed) and cheap to call;
 * the checkout re-resolves the chosen service server-side, so the client price is only ever a preview.
 */
router.get('/shipping/options', keyedLimiter(120, 60, req => clientIp(req), 'Please slow down.'), async (req: Request, res: Response) => {
  const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 56) : '';
  const subtotal = Number(req.query.subtotal ?? 0);
  if (country.length < 2) return res.status(400).json({ error: 'A destination country is required' });
  if (!Number.isFinite(subtotal) || subtotal < 0) return res.status(400).json({ error: 'Invalid subtotal' });
  try {
    const services = await servicesForCountry(client, country, subtotal);
    let fallback: { rate: number; freeOver: number | null; price: number; name: string } | null = null;
    if (services.length === 0) {
      // No services configured: keep the old single-rate behaviour so transport is never silently free.
      const { rows } = await client.query(
        `SELECT rate, free_over, label FROM shipping_rates WHERE active AND lower(country) IN (lower($1), '*')
         ORDER BY (country = '*') ASC LIMIT 1`, [country]);
      if (rows[0]) {
        const freeOver = rows[0].free_over === null ? null : Number(rows[0].free_over);
        fallback = { rate: Number(rows[0].rate), freeOver, price: freeOver !== null && subtotal >= freeOver ? 0 : Number(rows[0].rate), name: rows[0].label ?? 'Standard delivery' };
      } else {
        const cfg = getConfig();
        const freeOver = Number.isFinite(cfg.freeShippingThreshold) ? cfg.freeShippingThreshold : null;
        fallback = { rate: cfg.shippingFlat, freeOver, price: freeOver !== null && subtotal >= freeOver ? 0 : cfg.shippingFlat, name: 'Standard delivery' };
      }
    }
    res.set('Cache-Control', 'no-store').json({ country, subtotal, services, fallback });
  } catch (err) { fail(res, err); }
});

/**
 * Facet values and counts for a product list.
 *
 * Returned separately from the list itself so a page can fetch both, and so the counts
 * always describe exactly the filters in the query string. An unknown category is a 404
 * rather than an empty facet set, so a mistyped link is obvious.
 */
router.get('/facets', async (req: Request, res: Response) => {
  try {
    const filters = readFilters(req.query as Record<string, unknown>);
    // A chosen price band is shorthand for a min/max pair.
    const band = bandBounds(typeof req.query.priceBand === 'string' ? req.query.priceBand : null);
    if (band.min !== null && filters.minPrice === null) filters.minPrice = band.min;
    if (band.max !== null && filters.maxPrice === null) filters.maxPrice = band.max;

    const scope: Scope = {};
    if (typeof req.query.categoryid === 'string' && req.query.categoryid.trim()) {
      const id = Number(req.query.categoryid);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid category' });
      scope.categoryid = id;
    } else if (typeof req.query.category === 'string' && req.query.category.trim()) {
      // The storefront links categories by name, so accept that too.
      const found = (await client.query(`SELECT categoryid FROM categories WHERE lower(name) = lower($1) LIMIT 1`, [req.query.category.trim()])).rows[0];
      if (!found) return res.status(404).json({ error: 'Category not found' });
      scope.categoryid = found.categoryid;
    }

    const facets = await buildFacets(client, filters, scope);
    // Counts change whenever the catalogue or a filter changes, so they are never cached long.
    res.set('Cache-Control', 'public, max-age=30').json({ facets });
  } catch (err) { fail(res, err); }
});

export default router;
