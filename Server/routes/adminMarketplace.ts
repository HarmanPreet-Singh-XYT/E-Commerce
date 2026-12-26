import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { getConfig } from '../lib/config';
import { listConversations, readConversation, reply, setClosed } from '../lib/conversations';
import { recordClawback, recordPayout, sellerBalance, setSellerStatus } from '../lib/sellers';

/** Seller approvals, commission and payouts. Mounted inside the admin router (already behind requireAdmin + audit log). */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const check = (req: Request, res: Response) => { const v = validationResult(req); if (!v.isEmpty()) { badRequest(res, v); return false; } return true; };
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

// Conversations between customers and sellers: the store can read any of them, step in, and close or reopen them.
router.get('/conversations', checkSchema({ page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true }, closed: { in: ['query'], optional: true, isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { res.json(await listConversations({ kind: 'admin' }, { page: d.page, closed: d.closed })); } catch (err) { fail(res, err); }
});
router.get('/conversations/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  try { res.json(await readConversation(matchedData(req).id, { kind: 'admin' })); } catch (err) { fail(res, err); }
});
router.post('/conversations/:id/reply', checkSchema({ id, body: { in: ['body'], optional: { options: { values: 'null' } }, isString: true, trim: true, isLength: { options: { max: 2000 } }, errorMessage: 'Messages can be up to 2000 characters' }, image: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await reply(d.id, 'admin', d.body ?? '', d.image); res.status(201).json({ ok: true }); } catch (err) { fail(res, err); }
});
router.post('/conversations/:id/close', checkSchema({ id, closed: { in: ['body'], optional: true, isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await setClosed(d.id, d.closed ?? true); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

router.get('/sellers/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const sid = matchedData(req).id;
  try {
    const seller = (await client.query(
      `SELECT s.seller_id, s.company_name, s.name, s.email, s.phone_number, s.store_url, s.business_description, s.payout_details, s.status, s.applied_at, s.decided_at, s.decision_note,
              s.commission_percent, (s.userid IS NOT NULL) AS has_account, s.userid, (s.stripe_account_id IS NOT NULL) AS stripe_connected, s.stripe_ready
       FROM sellers s WHERE s.seller_id = $1`, [sid])).rows[0];
    if (!seller) return res.status(404).json({ error: 'Seller not found' });
    const [balance, payouts, products, recent, onboarding] = await Promise.all([
      sellerBalance(sid),
      client.query(`SELECT payoutid, amount, method, reference, note, createdat FROM seller_payouts WHERE seller_id = $1 ORDER BY payoutid DESC LIMIT 100`, [sid]),
      client.query(`SELECT COUNT(*) FILTER (WHERE archived_at IS NULL)::int AS live, COUNT(*)::int AS total FROM products WHERE seller_id = $1`, [sid]),
      client.query(
        `SELECT oi.orderid, p.title, oi.quantity, oi.unit_price, oi.seller_earning, oi.fulfilment_status FROM orderitems oi JOIN products p ON p.productid = oi.productid
         WHERE oi.seller_id = $1 ORDER BY oi.orderitemid DESC LIMIT 15`, [sid]),
      client.query(`SELECT answers FROM seller_application_answers WHERE seller_id = $1`, [sid]),
    ]);
    res.json({
      seller, balance, defaultCommission: getConfig().commissionPercent, payouts: payouts.rows, products: products.rows[0],
      recent: recent.rows, onboarding: onboarding.rows[0]?.answers ?? null,
    });
  } catch (err) { fail(res, err); }
});

router.post('/sellers/:id/status', checkSchema({
  id, status: { in: ['body'], isIn: { options: [['approved', 'rejected', 'suspended']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { await setSellerStatus(d.id, d.status, d.note); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

// Blank = use the store-wide rate.
router.put('/sellers/:id/commission', checkSchema({
  id, commission_percent: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE sellers SET commission_percent = $2 WHERE seller_id = $1 RETURNING seller_id`, [d.id, d.commission_percent ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Seller not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/sellers/:id/payouts', checkSchema({
  id, amount: { in: ['body'], isFloat: { options: { min: 0.01, max: 10_000_000 } }, toFloat: true },
  viaStripe: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  method: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { min: 2, max: 40 } }, errorMessage: 'Say how it was paid (bank transfer, PayPal, ...)' },
  reference: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 120 } } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  if (!d.viaStripe && !d.method) return res.status(400).json({ error: 'Say how it was paid (bank transfer, PayPal, ...)', fields: ['method'] });
  try { res.status(201).json(await recordPayout(d.id, { amount: d.amount, method: d.method ?? 'Stripe', reference: d.reference, note: d.note, by: req.adminId as number, viaStripe: d.viaStripe })); } catch (err) { fail(res, err); }
});

router.post('/sellers/:id/clawbacks', checkSchema({
  id, amount: { in: ['body'], isFloat: { options: { min: 0.01, max: 10_000_000 } }, toFloat: true },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!check(req, res)) return;
  const d = matchedData(req);
  try { res.status(201).json(await recordClawback(d.id, { amount: d.amount, note: d.note, by: req.adminId as number })); } catch (err) { fail(res, err); }
});

export default router;
