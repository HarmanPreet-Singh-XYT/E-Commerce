import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';

/** Anonymous impression/click beacons for sponsored placements. */
const router = express.Router();

router.post('/:id/event', keyedLimiter(300, 60 * 60, (req: Request) => `boost:${clientIp(req)}`, 'Too many requests.'), async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const kind = String(req.body?.kind ?? '');
  if (!Number.isInteger(id) || id < 1 || !['impression', 'click'].includes(kind)) return res.status(204).end();
  try {
    const c = (await client.query(
      `SELECT 1 FROM boost_campaigns WHERE campaignid = $1 AND status = 'active' AND CURRENT_DATE BETWEEN starts_on AND ends_on`, [id])).rows[0];
    if (c) await client.query(`INSERT INTO boost_events (campaignid, kind) VALUES ($1,$2)`, [id, kind]);
  } catch (err) { console.error('boost event', err); }
  res.status(204).end();
});

export default router;
