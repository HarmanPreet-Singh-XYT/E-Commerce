import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { assertAccess, listConversations, readConversation, reply, startConversation } from '../lib/conversations';
import { keyedLimiter } from '../middleware/rateLimit';
import { uploadHandlers } from '../lib/uploads';

/** A customer's conversations with sellers. Mounted behind requireUser; the session decides whose they are. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const optId = { in: ['body' as const], optional: { options: { values: 'null' as const } }, isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const body = { in: ['body' as const], optional: { options: { values: 'null' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 2000 } }, errorMessage: 'Messages can be up to 2000 characters' };
const image = { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const };

const startLimiter = keyedLimiter(10, 60 * 60, req => (req.userId ? `msg-new:${req.userId}` : undefined), 'You have started a lot of conversations. Please try again later.');
const replyLimiter = keyedLimiter(40, 60 * 60, req => (req.userId ? `msg-reply:${req.userId}` : undefined), 'You are sending messages too quickly. Please try again later.');

router.get('/', checkSchema({ page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try { res.json(await listConversations({ kind: 'customer', userid: req.userId as number }, { page: matchedData(req).page })); } catch (err) { fail(res, err); }
});

// A picture to attach (any signed-in customer; the same checks and hourly limit as seller and admin uploads).
router.post('/upload', ...uploadHandlers);

router.post('/', startLimiter, checkSchema({
  seller_id: { ...id, in: ['body'] }, productid: optId, orderid: optId,
  subject: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 200 } }, errorMessage: 'Give your message a short subject' }, body, image,
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { res.status(201).json({ conversationid: await startConversation({ userid: req.userId as number, sellerId: d.seller_id, productid: d.productid, orderid: d.orderid, subject: d.subject, body: d.body ?? '', image: d.image }) }); } catch (err) { fail(res, err); }
});

router.get('/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try { res.json(await readConversation(matchedData(req).id, { kind: 'customer', userid: req.userId as number })); } catch (err) { fail(res, err); }
});

router.post('/:id/reply', replyLimiter, checkSchema({ id, body, image }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    await assertAccess(d.id, { kind: 'customer', userid: req.userId as number });
    await reply(d.id, 'customer', d.body ?? '', d.image);
    res.status(201).json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
