import express, { Request, Response } from 'express';
import { client } from '../data/DB';

/** Public seller storefront: who a seller is and what they have on sale. Contact details and payout info are never exposed. */
const router = express.Router();

router.get('/sellers/:id', async (req: Request, res: Response) => {
  const sid = Number(req.params.id);
  if (!Number.isInteger(sid) || sid < 1 || sid > 2_147_483_647) return res.status(404).json({ error: 'Seller not found' });
  try {
    const seller = (await client.query(
      `SELECT seller_id, company_name, business_description, store_url, join_date, tagline, shipping_policy, return_policy, profile_image_url, banner_url, shipping_rate, free_shipping_over FROM sellers WHERE seller_id = $1 AND status = 'approved'`, [sid])).rows[0];
    if (!seller) return res.status(404).json({ error: 'Seller not found' });
    const products = (await client.query(
      `SELECT p.productid, p.title, p.price, p.discount, p.stock, COALESCE(pp.stars, 0) AS stars, i.imglink, i.imgalt
       FROM products p JOIN productimages i ON i.productid = p.productid AND i.isprimary LEFT JOIN productparams pp ON pp.productid = p.productid
       WHERE p.seller_id = $1 AND p.archived_at IS NULL AND p.online_store ORDER BY p.productid DESC LIMIT 100`, [sid])).rows;
    const r = (await client.query(
      `SELECT COUNT(*)::int AS n, ROUND(AVG(r.rating)::numeric, 1) AS avg FROM reviews r JOIN products p ON p.productid = r.productid WHERE p.seller_id = $1`, [sid])).rows[0];
    res.json({ seller: { ...seller, review_count: r.n, rating: r.n ? Number(r.avg) : null }, products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

export default router;
