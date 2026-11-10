import express, { Request, Response } from 'express';
import { toHttp } from '../lib/errors';
import { listSavedCards, removeSavedCard } from '../lib/savedCards';

/** Cards the customer chose to save at checkout (kept by Stripe): list them, and remove one. Mounted behind requireUser. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

router.get('/', async (req: Request, res: Response) => {
  try { res.set('Cache-Control', 'private, no-store').json({ cards: await listSavedCards(req.userId as number) }); } catch (err) { fail(res, err); }
});

router.delete('/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!/^pm_[A-Za-z0-9_]{6,64}$/.test(id)) return res.status(404).json({ error: 'Card not found' });
  try { await removeSavedCard(req.userId as number, id); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

export default router;
