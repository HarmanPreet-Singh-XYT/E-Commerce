import express from 'express';
import { client } from '../data/DB';

const router = express.Router();

/** Everything the client needs to build sitemap.xml: public, cheap, and free of any user data. */
router.get('/seo/sitemap', async (_req, res) => {
  try {
    const [products, categories, articles, sellers] = await Promise.all([
      client.query(`SELECT productid, updatedat FROM products WHERE archived_at IS NULL ORDER BY productid`),
      client.query(`SELECT name, maincategory FROM categories ORDER BY maincategory, name`),
      client.query(`SELECT article_id, published_date FROM articles ORDER BY article_id`).catch(() => ({ rows: [] })),
      client.query(`SELECT s.seller_id FROM sellers s WHERE s.status = 'approved' AND EXISTS (SELECT 1 FROM products p WHERE p.seller_id = s.seller_id AND p.archived_at IS NULL) ORDER BY s.seller_id`),
    ]);
    res.json({ products: products.rows, categories: categories.rows, articles: articles.rows, sellers: sellers.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/** Minimal public facts about one product for page metadata and structured data (does not count as a view). */
router.get('/seo/product/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return res.status(404).json({ error: 'Not found' });
  try {
    const { rows } = await client.query(
      `SELECT p.productid, p.title, p.description, p.discount AS price, p.price AS list_price, p.stock,
              pp.stars, c.name AS category,
              (SELECT imglink FROM productimages WHERE productid = p.productid AND isprimary LIMIT 1) AS image,
              (SELECT json_agg(i.imglink ORDER BY i.isprimary DESC, i.imageid) FROM productimages i WHERE i.productid = p.productid) AS images,
              (SELECT imgalt FROM productimages WHERE productid = p.productid AND isprimary LIMIT 1) AS image_alt,
              s.seller_id, s.company_name AS seller,
              (SELECT COUNT(*)::int FROM reviews WHERE productid = p.productid) AS review_count
       FROM products p
       LEFT JOIN productparams pp ON pp.productid = p.productid
       LEFT JOIN categories c ON c.categoryid = p.categoryid
       LEFT JOIN sellers s ON s.seller_id = p.seller_id AND s.status = 'approved'
       WHERE p.productid = $1 AND p.archived_at IS NULL`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

export default router;
