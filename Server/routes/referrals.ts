import express, { Request, Response } from 'express';
import { requireUser } from '../lib/auth';
import { toHttp } from '../lib/errors';
import { referralSummary } from '../lib/referrals';

/** The customer's refer-and-earn page: their code, invited friends and store-credit history. */
const router = express.Router();

router.get('/me', requireUser, async (req: Request, res: Response) => {
  try { res.json(await referralSummary(req.userId as number)); }
  catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
