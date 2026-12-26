import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { getConfig } from '../lib/config';
import { toCents } from '../lib/pricing';
import { getStripe } from '../lib/stripeClient';
import { settlePreorderBalance } from '../lib/orders';

/** Paying the outstanding balance of a pre-order, months after the deposit. Mounted behind requireUser. */
const router = express.Router();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

router.post('/user/orders/:id/pay-balance', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const orderid = matchedData(req).id as number;
  try {
    const o = (await client.query(
      `SELECT balance_due, balance_paid_at, is_preorder, orderstatus FROM orders WHERE orderid = $1 AND userid = $2`,
      [orderid, req.userId])).rows[0];
    if (!o) return res.status(404).json({ error: 'Order not found' });
    if (!o.is_preorder) return res.status(400).json({ error: 'This is not a pre-order' });
    if (o.balance_paid_at || Number(o.balance_due) <= 0) return res.status(400).json({ error: 'There is no balance left to pay' });
    if (['Cancelled', 'Failed', 'Refunded'].includes(o.orderstatus)) return res.status(409).json({ error: 'This order is closed' });
    const amount = toCents(Number(o.balance_due));
    if (amount < 50) return res.status(400).json({ error: 'The balance is below the minimum card charge' });
    // The same amount for the same order returns the same intent, so a double click or a second tab cannot create two payable intents.
    const intent = await getStripe().paymentIntents.create({
      amount, currency: getConfig().currency,
      automatic_payment_methods: { enabled: true },
      metadata: { orderid: String(orderid), purpose: 'balance' },
    }, { idempotencyKey: `balance-${orderid}-${amount}` });
    await client.query(`UPDATE orders SET balance_payment_intent = $2 WHERE orderid = $1`, [orderid, intent.id]);
    res.json({ clientSecret: intent.client_secret, amount: Number(o.balance_due), currency: getConfig().currency });
  } catch (err) {
    console.error('could not start balance payment', err);
    res.status(502).json({ error: 'The payment service is unavailable. Please try again.' });
  }
});

router.post('/user/orders/:id/confirm-balance', checkSchema({
  id,
  paymentid: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 3, max: 255 } }, matches: { options: /^[A-Za-z0-9_]+$/ } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const orderid = d.id as number;
  try {
    const owns = (await client.query(`SELECT 1 FROM orders WHERE orderid = $1 AND userid = $2`, [orderid, req.userId]))?.rowCount ?? 0;
    if (!owns) return res.status(404).json({ error: 'Order not found' });
    const intent = await getStripe().paymentIntents.retrieve(d.paymentid as string);
    if (intent.metadata?.orderid !== String(orderid) || intent.metadata?.purpose !== 'balance') {
      return res.status(400).json({ error: 'That payment does not belong to this order' });
    }
    if (intent.status !== 'succeeded') return res.status(402).json({ error: 'The payment is not complete yet' });
    const settled = await settlePreorderBalance(intent);
    res.json({ ok: true, settled });
  } catch (err) {
    console.error('could not confirm balance payment', err);
    res.status(502).json({ error: 'Could not verify the payment. Please try again.' });
  }
});

export default router;
