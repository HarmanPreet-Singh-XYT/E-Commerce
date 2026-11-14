import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { siteUrl, storeName } from '../lib/store';

/** Product feed for Meta Commerce Manager. Public, cached, and only contains live online products. */
const router = express.Router();
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));

router.get('/feed/meta', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT p.productid, p.title, p.description, p.price, p.discount, p.stock, p.archived_at,
              (SELECT imglink FROM productimages i WHERE i.productid = p.productid AND i.isprimary LIMIT 1) AS imglink,
              c.name AS category
       FROM products p LEFT JOIN categories c ON c.categoryid = p.categoryid
       WHERE p.archived_at IS NULL AND p.online_store
       ORDER BY p.productid DESC LIMIT 5000`)).rows;
    const base = siteUrl();
    const body = rows.map(p => {
      const price = Number(p.discount || p.price || 0).toFixed(2);
      const image = /^https?:\/\//.test(String(p.imglink ?? '')) ? p.imglink : `${base}${p.imglink ?? ''}`;
      return `<item>
  <g:id>${p.productid}</g:id>
  <title>${esc(p.title)}</title>
  <description>${esc(p.description)}</description>
  <link>${esc(`${base}/product/${p.productid}`)}</link>
  <g:image_link>${esc(image)}</g:image_link>
  <g:price>${price} ${esc(process.env.CURRENCY?.toUpperCase() ?? 'USD')}</g:price>
  <g:availability>${Number(p.stock) > 0 ? 'in stock' : 'out of stock'}</g:availability>
  <g:condition>new</g:condition>
  <g:brand>${esc(storeName())}</g:brand>
  ${p.category ? `<g:product_type>${esc(p.category)}</g:product_type>` : ''}
</item>`;
    }).join('\n');
    res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
  <title>${esc(storeName())}</title>
  <link>${esc(base)}</link>
  <description>${esc(storeName())} product feed</description>
${body}
</channel>
</rss>`);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal Server Error' }); }
});

export default router;
