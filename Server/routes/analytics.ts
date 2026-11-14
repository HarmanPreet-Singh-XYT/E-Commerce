import express, { Request, Response } from 'express';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { recordView } from '../lib/analytics';
import { toHttp } from '../lib/errors';

/** First-party page-view beacon. Analytics only, never linked to an account. */
const router = express.Router();

router.post('/view', keyedLimiter(240, 60 * 60, (req: Request) => `view:${clientIp(req)}`, 'Too many requests.'), async (req: Request, res: Response) => {
  try {
    await recordView({
      path: req.body?.path, sessionId: req.body?.sessionId, referrer: req.body?.referrer,
      ip: clientIp(req), userAgent: req.headers['user-agent'],
      country: String((req.headers['cf-ipcountry'] ?? req.headers['x-vercel-ip-country'] ?? '').toString()),
    });
    res.status(204).end();
  } catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
