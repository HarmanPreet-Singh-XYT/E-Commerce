import express, { Request, Response } from 'express';
import { requireUser } from '../lib/auth';
import { toHttp } from '../lib/errors';
import { loyaltySummary } from '../lib/loyalty';

/** The customer's rewards page: points balance, tier and history. */
const router = express.Router();

router.get('/me', requireUser, async (req: Request, res: Response) => {
  try { res.json(await loyaltySummary(req.userId as number)); }
  catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
