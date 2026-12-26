import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { getConfig } from '../lib/config';
import { sellerBalance } from '../lib/sellers';
import { getStripe } from '../lib/stripeClient';
import { toCents } from '../lib/pricing';
import { createSettlementRun } from '../lib/settlements';

/** Batch payouts for matured seller earnings. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

router.get('/settlements', async (_req: Request, res: Response) => {
  try {
    res.json({ runs: (await client.query(
      `SELECT r.runid, r.period_start, r.period_end, r.status, r.total, r.createdat, r.paidat,
              (SELECT COUNT(*)::int FROM settlement_items si WHERE si.runid = r.runid) AS items,
              (SELECT COUNT(DISTINCT si.seller_id)::int FROM settlement_items si WHERE si.runid = r.runid) AS sellers
       FROM settlement_runs r ORDER BY r.runid DESC LIMIT 100`)).rows.map(r => ({ ...r, total: Number(r.total) })) });
  } catch (err) { fail(res, err); }
});

router.get('/settlements/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const run = (await client.query(`SELECT * FROM settlement_runs WHERE runid = $1`, [matchedData(req).id])).rows[0];
    if (!run) return res.status(404).json({ error: 'Settlement run not found' });
    const sellers = (await client.query(
      `SELECT si.seller_id, s.company_name, SUM(si.amount) AS amount, COUNT(*)::int AS items
       FROM settlement_items si JOIN sellers s ON s.seller_id = si.seller_id WHERE si.runid = $1
       GROUP BY si.seller_id, s.company_name ORDER BY s.company_name`, [matchedData(req).id])).rows
      .map(r => ({ ...r, amount: Number(r.amount) }));
    res.json({ run: { ...run, total: Number(run.total) }, sellers });
  } catch (err) { fail(res, err); }
});

// Gathers matured, unsettled earnings from delivered items in the period.
router.post('/settlements', checkSchema({
  from: { in: ['body'], isISO8601: true },
  to: { in: ['body'], isISO8601: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Use valid dates' });
  const d = matchedData(req);
  try {
    res.status(201).json(await createSettlementRun({ from: d.from, to: d.to, by: req.adminId ?? null }));
  } catch (err) { fail(res, err); }
});

router.patch('/settlements/:id/status', checkSchema({
  id, status: { in: ['body'], isIn: { options: [['paid', 'cancelled']] } },
  viaStripe: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid status' });
  const d = matchedData(req);
  try {
    await withTransaction(async conn => {
      const run = (await conn.query(`SELECT * FROM settlement_runs WHERE runid = $1 FOR UPDATE`, [d.id])).rows[0];
      if (!run) throw new CheckoutError('NOT_FOUND', 'Settlement run not found');
      if (run.status !== 'draft') throw new CheckoutError('INVALID_STATE', 'This run is already closed');
      if (d.status === 'cancelled') {
        // Give the items back to the next run.
        await conn.query(`DELETE FROM settlement_items WHERE runid = $1`, [d.id]);
        await conn.query(`UPDATE settlement_runs SET status = 'cancelled', total = 0 WHERE runid = $1`, [d.id]);
        return;
      }
      const sellers = (await conn.query(
        `SELECT si.seller_id, SUM(si.amount) AS amount, s.company_name, s.email, s.stripe_account_id, s.stripe_ready
         FROM settlement_items si JOIN sellers s ON s.seller_id = si.seller_id
         WHERE si.runid = $1 GROUP BY si.seller_id, s.company_name, s.email, s.stripe_account_id, s.stripe_ready`, [d.id])).rows;
      const viaStripe = req.body?.viaStripe === true;
      if (viaStripe) {
        // Check every seller before moving any money, so a run is never half paid.
        const notReady = sellers.filter(s => Number(s.amount) > 0 && !(s.stripe_account_id && s.stripe_ready));
        if (notReady.length) {
          throw new CheckoutError('INVALID_STATE', `These sellers have not finished Stripe setup: ${notReady.map(s => s.company_name).join(', ')}. Pay the run manually instead.`);
        }
      }
      // Lock the seller rows so a manual payout cannot slip in between the balance check and the insert.
      const sellerIds = [...new Set(sellers.map(s => Number(s.seller_id)))].sort((a, b) => a - b);
      if (sellerIds.length) await conn.query(`SELECT seller_id FROM sellers WHERE seller_id = ANY($1) ORDER BY seller_id FOR UPDATE`, [sellerIds]);
      // Check every balance before moving money, so a run is never half paid.
      for (const s of sellers) {
        const amount = Number(s.amount);
        if (amount <= 0) continue;
        const bal = await sellerBalance(s.seller_id, conn);
        if (amount > bal.available + 0.001) {
          throw new CheckoutError('INVALID_STATE', `Run ${d.id} pays ${amount.toFixed(2)} but only ${bal.available.toFixed(2)} is available now for seller #${s.seller_id}.`)
        }
      }
      for (const s of sellers) {
        const amount = Number(s.amount);
        if (amount <= 0) continue;
        let method = 'Settlement run';
        let reference = `RUN-${d.id}`;
        if (viaStripe) {
          const transfer = await getStripe().transfers.create(
            {
              amount: toCents(amount), currency: getConfig().currency, destination: s.stripe_account_id,
              transfer_group: `settlement-${d.id}`, metadata: { runid: String(d.id), seller_id: String(s.seller_id) },
            },
            { idempotencyKey: `settlement-${d.id}-${s.seller_id}` });
          method = 'Stripe';
          reference = transfer.id;
        }
        await conn.query(
          `INSERT INTO seller_payouts (seller_id, amount, method, reference, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [s.seller_id, amount, method, reference, `Settlement run #${d.id}`, req.adminId ?? null]);
      }
      await conn.query(`UPDATE settlement_runs SET status = 'paid', paidat = now() WHERE runid = $1`, [d.id]);
    });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
