import express, { Request, Response } from 'express';
import { analyticsSummary } from '../lib/analytics';
import { toHttp } from '../lib/errors';

/** Traffic dashboard. Mounted inside the admin router. */
const router = express.Router();

router.get('/analytics', async (req: Request, res: Response) => {
  const days = Number(req.query.days ?? 30);
  try { res.json(await analyticsSummary(Number.isFinite(days) ? days : 30)); }
  catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
