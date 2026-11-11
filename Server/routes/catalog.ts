import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { enrichProducts } from './siteData';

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
       FROM brands b LEFT JOIN products p ON p.brandid = b.brandid AND p.archived_at IS NULL
       GROUP BY b.brandid ORDER BY b.featured DESC, b.name`)).rows;
    res.set('Cache-Control', 'public, max-age=60').json({ brands: rows });
  } catch (err) { fail(res, err); }
});

router.get('/brands/:slug/products', slugParam, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    const brand = (await client.query(`SELECT brandid, name, slug, description FROM brands WHERE lower(slug) = $1`, [matchedData(req).slug])).rows[0];
    if (!brand) return res.status(404).json({ error: 'Brand not found' });
    const rows = (await client.query(`${LIST} WHERE products.archived_at IS NULL AND products.brandid = $1 ORDER BY products.productid DESC`, [brand.brandid])).rows;
    res.json({ brand, products: await enrichProducts(rows) });
  } catch (err) { fail(res, err); }
});

router.get('/collections', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT c.collectionid, c.name, c.slug, c.description, COUNT(p.productid)::int AS products
       FROM collections c LEFT JOIN collection_products cp ON cp.collectionid = c.collectionid
       LEFT JOIN products p ON p.productid = cp.productid AND p.archived_at IS NULL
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
       WHERE products.archived_at IS NULL AND cp.collectionid = $1 ORDER BY products.productid DESC`, [col.collectionid])).rows;
    res.json({ collection: col, products: await enrichProducts(rows) });
  } catch (err) { fail(res, err); }
});

export default router;
