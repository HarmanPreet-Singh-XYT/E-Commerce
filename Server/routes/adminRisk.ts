import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { assessOrder, reviewRisk } from '../lib/risk';

/** Order risk: what was flagged, why, and what an admin decided. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

router.get('/risk', checkSchema({
  level: { in: ['query'], optional: true, isIn: { options: [['low', 'medium', 'high']] } },
  held: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid filter' });
  const d = matchedData(req);
  const args: unknown[] = [];
  const where: string[] = [];
  if (d.level) { args.push(d.level); where.push(`r.level = $${args.length}`); }
  if (d.held) where.push(`o.held_at IS NOT NULL`);
  try {
    const orders = (await client.query(
      `SELECT o.orderid, o.orderstatus, o.totalamount, o.createdat, u.username, u.email,
              o.held_at, o.hold_reason, r.score, r.level, r.reasons, r.decision, r.reviewed_at, r.note
       FROM order_risk r JOIN orders o ON o.orderid = r.orderid JOIN users u ON u.userid = o.userid
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY o.held_at IS NULL, r.score DESC, o.createdat DESC LIMIT 200`, args)).rows;
    res.json({
      orders,
      heldCount: Number((await client.query(`SELECT COUNT(*)::int AS n FROM orders WHERE held_at IS NOT NULL`)).rows[0].n),
    });
  } catch (err) { fail(res, err); }
});

router.get('/risk/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const orderid = matchedData(req).id as number;
  try {
    const row = (await client.query(
      `SELECT o.orderid, o.orderstatus, o.totalamount, o.createdat, o.held_at, o.hold_reason,
              u.username, u.email, u.createdat AS account_created,
              r.score, r.level, r.reasons, r.decision, r.reviewed_at, r.note
       FROM orders o JOIN users u ON u.userid = o.userid
       LEFT JOIN order_risk r ON r.orderid = o.orderid WHERE o.orderid = $1`, [orderid])).rows[0];
    if (!row) return res.status(404).json({ error: 'Order not found' });
    // Re-score so an admin sees the current picture, not what it was at checkout.
    const live = await assessOrder(client, orderid);
    const attempts = (await client.query(
      `SELECT outcome, amount, createdat FROM payment_attempts WHERE userid = (SELECT userid FROM orders WHERE orderid = $1)
       ORDER BY createdat DESC LIMIT 20`, [orderid])).rows;
    res.json({ ...row, live, attempts });
  } catch (err) { fail(res, err); }
});

router.post('/risk/:id/review', checkSchema({
  id,
  decision: { in: ['body'], isIn: { options: [['approve', 'hold', 'cancel']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Choose approve, hold or cancel.' });
  const d = matchedData(req);
  try {
    const found = await reviewRisk(d.id as number, d.decision as 'approve' | 'hold' | 'cancel', req.adminId, d.note as string | undefined);
    if (!found) return res.status(404).json({ error: 'This order has no risk record to review.' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
