import express, { Request, Response } from 'express';
import { client } from '../data/DB';

/** Scheduled campaign banners shown to shoppers. */
const router = express.Router();

router.get('/campaigns', async (req: Request, res: Response) => {
  const placement = String(req.query.placement ?? 'home_top').slice(0, 40);
  try {
    const rows = (await client.query(
      `SELECT bannerid, title, body, link_url, image_url, placement, priority
       FROM campaign_banners
       WHERE active AND placement = $1 AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
       ORDER BY priority DESC, bannerid DESC LIMIT 3`, [placement])).rows;
    res.set('Cache-Control', 'public, max-age=30').json({ campaigns: rows });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal Server Error' }); }
});

export default router;
