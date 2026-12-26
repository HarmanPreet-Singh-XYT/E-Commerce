import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { sendCsv } from '../lib/csv';
import { REFUND_SHARE } from '../lib/sql';
import { accountMail } from '../lib/mailer';
import { siteUrl, storeName } from '../lib/store';

/**
 * Finance: what the store earned, what the goods cost, what was spent, and what is still owed.
 * Mounted inside the admin router, so every route is behind requireAdmin + the audit log.
 */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const idParam = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const date = { in: ['query' as const], optional: true as const, isISO8601: true as const };
const range = (d: Record<string, unknown>) => {
  const to = typeof d.to === 'string' && d.to ? d.to.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const from = typeof d.from === 'string' && d.from ? d.from.slice(0, 10) : `${to.slice(0, 8)}01`;
  return { from, to };
};
/** True when the queried window is backwards or absurdly wide. */
const badRange = (d: Record<string, unknown>): boolean => {
  const { from, to } = range(d);
  const f = new Date(`${from}T00:00:00Z`).getTime(), t = new Date(`${to}T00:00:00Z`).getTime();
  if (!Number.isFinite(f) || !Number.isFinite(t) || f > t) return true;
  return (t - f) / 86_400_000 > 3660;
};

const money = (v: unknown) => Number(v ?? 0);

router.get('/finance/overview', checkSchema({ from: date, to: date }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Use valid dates' });
  if (badRange(matchedData(req))) return res.status(400).json({ error: 'Choose a date range that starts before it ends (up to 10 years).' });
  const { from, to } = range(matchedData(req));
  try {
    const [orders, refunds, cogs, expenses, recent] = await Promise.all([
      client.query(
        `SELECT COALESCE(SUM(o.totalamount),0) AS gross, COUNT(*)::int AS orders
         FROM orders o WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2`, [from, to]),
      client.query(
        `SELECT COALESCE(SUM(GREATEST(p.refunded_amount - COALESCE(p.item_refunded,0), 0)),0) AS refunded FROM payments p JOIN orders o ON o.orderid = p.orderid
         WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2`, [from, to]),
      client.query(
        `SELECT COALESCE(SUM(oi.cost_price * oi.quantity),0) AS cogs,
                COUNT(*) FILTER (WHERE oi.cost_price IS NULL)::int AS without_cost, COUNT(*)::int AS items
         FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid
         WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2`, [from, to]),
      client.query(`SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE spent_on BETWEEN $1 AND $2`, [from, to]),
      client.query(
        `SELECT date_trunc('day', o.createdat)::date AS day, COALESCE(SUM(o.totalamount),0) AS income, COUNT(*)::int AS orders
         FROM orders o WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2
         GROUP BY 1 ORDER BY 1`, [from, to]),
    ]);
    const gross = money(orders.rows[0].gross);
    const refunded = money(refunds.rows[0].refunded);
    const income = gross - refunded;
    const goodsCost = money(cogs.rows[0].cogs);
    const spent = money(expenses.rows[0].total);
    const grossProfit = income - goodsCost;
    const items = Number(cogs.rows[0].items);
    res.json({
      from, to,
      income, gross, refunded, orders: Number(orders.rows[0].orders),
      cogs: goodsCost, grossProfit, expenses: spent, netProfit: grossProfit - spent,
      withoutCost: Number(cogs.rows[0].without_cost),
      withoutCostPercent: items > 0 ? Math.round((Number(cogs.rows[0].without_cost) / items) * 1000) / 10 : 0,
      daily: recent.rows.map(r => ({ day: r.day, income: money(r.income), orders: Number(r.orders) })),
    });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------------- expenses
const expenseBody = {
  category: { in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min: 1, max: 60 } } },
  description: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isString: true as const, trim: true as const, isLength: { options: { max: 255 } } },
  amount: { in: ['body' as const], isFloat: { options: { min: 0.01, max: 99_999_999 } }, toFloat: true as const },
  spentOn: { in: ['body' as const], optional: { options: { values: 'falsy' as const } }, isISO8601: true as const },
};
router.get('/finance/expenses', checkSchema({ page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  const page = Number(matchedData(req).page ?? 1);
  try {
    const total = Number((await client.query(`SELECT COUNT(*)::int AS n FROM expenses`)).rows[0].n);
    const rows = (await client.query(
      `SELECT expenseid, category, description, amount, spent_on, createdat FROM expenses ORDER BY spent_on DESC, expenseid DESC LIMIT 50 OFFSET ${(page - 1) * 50}`)).rows;
    res.json({ page, limit: 50, total, expenses: rows.map(r => ({ ...r, amount: money(r.amount) })) });
  } catch (err) { fail(res, err); }
});
router.post('/finance/expenses', checkSchema(expenseBody), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the expense details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO expenses (category, description, amount, spent_on, created_by) VALUES ($1,$2,$3,COALESCE($4::date, CURRENT_DATE),$5) RETURNING *`,
      [d.category, d.description ?? null, d.amount, d.spentOn ?? null, req.adminId ?? null]);
    res.status(201).json({ expense: { ...r.rows[0], amount: money(r.rows[0].amount) } });
  } catch (err) { fail(res, err); }
});
router.patch('/finance/expenses/:id', checkSchema({ id: idParam, ...expenseBody, category: { ...expenseBody.category, optional: true as const }, amount: { ...expenseBody.amount, optional: true as const } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the expense details' });
  const b = req.body ?? {};
  const sets: string[] = [];
  const args: unknown[] = [matchedData(req).id];
  if (b.category !== undefined) { args.push(String(b.category).trim()); sets.push(`category = $${args.length}`); }
  if (b.description !== undefined) { args.push(b.description ? String(b.description).trim() : null); sets.push(`description = $${args.length}`); }
  if (b.amount !== undefined) { args.push(Number(b.amount)); sets.push(`amount = $${args.length}`); }
  if (b.spentOn !== undefined) { args.push(b.spentOn || null); sets.push(`spent_on = COALESCE($${args.length}::date, spent_on)`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE expenses SET ${sets.join(', ')} WHERE expenseid = $1 RETURNING *`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Expense not found' });
    res.json({ expense: { ...r.rows[0], amount: money(r.rows[0].amount) } });
  } catch (err) { fail(res, err); }
});
router.delete('/finance/expenses/:id', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM expenses WHERE expenseid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Expense not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------------- receivables
router.get('/finance/receivables', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT s.seller_id, s.company_name,
              COALESCE(SUM(oi.seller_earning * (1 - ${REFUND_SHARE})),0) AS earnings,
              COALESCE(SUM(oi.unit_price * oi.quantity),0) AS gross,
              COUNT(DISTINCT oi.orderid)::int AS orders,
              COALESCE((SELECT SUM(amount) FROM seller_payouts sp WHERE sp.seller_id = s.seller_id),0) AS paid
       FROM sellers s
       JOIN orderitems oi ON oi.seller_id = s.seller_id AND oi.fulfilment_status <> 'Cancelled'
       JOIN orders o ON o.orderid = oi.orderid AND o.orderstatus NOT IN ('Failed','Cancelled')
       JOIN payments p ON p.orderid = o.orderid
       GROUP BY s.seller_id ORDER BY earnings DESC`)).rows.map(r => ({
      seller_id: r.seller_id, company_name: r.company_name, orders: Number(r.orders),
      gross: money(r.gross), earnings: money(r.earnings), commission: money(r.gross) - money(r.earnings),
      paid: money(r.paid), owed: Math.max(0, money(r.earnings) - money(r.paid)),
    }));
    res.json({
      sellers: rows,
      totals: rows.reduce((t, r) => ({
        earnings: t.earnings + r.earnings, commission: t.commission + r.commission,
        paid: t.paid + r.paid, owed: t.owed + r.owed,
      }), { earnings: 0, commission: 0, paid: 0, owed: 0 }),
    });
  } catch (err) { fail(res, err); }
});

// ----------------------------------------------------------------------- payments
router.get('/payments/transactions', checkSchema({
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  method: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 30 } } },
  page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const page = Number(d.page ?? 1);
  const args: unknown[] = [];
  const where: string[] = [];
  if (d.q) {
    args.push(`%${d.q}%`);
    const like = `$${args.length}`;
    const clauses = [`u.email ILIKE ${like}`, `u.username ILIKE ${like}`, `p.transactionid ILIKE ${like}`, `p.paymentgateway_id ILIKE ${like}`];
    // A purely numeric search also matches the order id exactly.
    if (/^\d{1,9}$/.test(String(d.q))) { args.push(Number(d.q)); clauses.push(`o.orderid = $${args.length}`); }
    where.push(`(${clauses.join(' OR ')})`);
  }
  if (d.method) { args.push(d.method); where.push(`p.paymentmethod = $${args.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  try {
    const [totals, total, rows] = await Promise.all([
      client.query(`SELECT COALESCE(SUM(p.amount),0) AS volume, COALESCE(SUM(p.refunded_amount),0) AS refunded,
                           COUNT(*) FILTER (WHERE p.paymentstatus = 'Pending')::int AS pending
                    FROM payments p JOIN orders o ON o.orderid = p.orderid JOIN users u ON u.userid = o.userid ${w}`, args),
      client.query(`SELECT COUNT(*)::int AS n FROM payments p JOIN orders o ON o.orderid = p.orderid JOIN users u ON u.userid = o.userid ${w}`, args),
      client.query(
        `SELECT p.paymentid, p.orderid, p.paymentmethod, p.paymentstatus, p.amount, p.refunded_amount, p.currency,
                p.transactionid, p.createdat, u.email, u.username
         FROM payments p JOIN orders o ON o.orderid = p.orderid JOIN users u ON u.userid = o.userid ${w}
         ORDER BY p.paymentid DESC LIMIT 50 OFFSET ${(page - 1) * 50}`, args),
    ]);
    res.json({
      page, limit: 50, total: Number(total.rows[0].n),
      totals: { volume: money(totals.rows[0].volume), refunded: money(totals.rows[0].refunded), net: money(totals.rows[0].volume) - money(totals.rows[0].refunded), pending: Number(totals.rows[0].pending) },
      transactions: rows.rows.map(r => ({ ...r, amount: money(r.amount), refunded_amount: money(r.refunded_amount) })),
    });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------------ reports
router.get('/finance/reports', checkSchema({ from: date, to: date }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Use valid dates' });
  if (badRange(matchedData(req))) return res.status(400).json({ error: 'Choose a date range that starts before it ends (up to 10 years).' });
  const { from, to } = range(matchedData(req));
  try {
    const [income, cogs, expenses] = await Promise.all([
      client.query(`SELECT o.createdat::date AS day, COALESCE(SUM(o.totalamount),0) AS v FROM orders o
                    WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
      client.query(`SELECT o.createdat::date AS day, COALESCE(SUM(oi.cost_price * oi.quantity),0) AS v
                    FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid
                    WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
      client.query(`SELECT spent_on AS day, COALESCE(SUM(amount),0) AS v FROM expenses WHERE spent_on BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
    ]);
    const days = new Map<string, { day: string; income: number; cogs: number; expenses: number }>();
    const touch = (day: string) => {
      const key = new Date(day).toISOString().slice(0, 10);
      if (!days.has(key)) days.set(key, { day: key, income: 0, cogs: 0, expenses: 0 });
      return days.get(key)!;
    };
    for (const r of income.rows) touch(String(r.day)).income = money(r.v);
    for (const r of cogs.rows) touch(String(r.day)).cogs = money(r.v);
    for (const r of expenses.rows) touch(String(r.day)).expenses = money(r.v);
    const rows = [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).map(r => ({ ...r, profit: r.income - r.cogs - r.expenses }));
    res.json({ from, to, rows });
  } catch (err) { fail(res, err); }
});

router.get('/finance/reports.csv', checkSchema({ from: date, to: date }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Use valid dates' });
  if (badRange(matchedData(req))) return res.status(400).json({ error: 'Choose a date range that starts before it ends (up to 10 years).' });
  const { from, to } = range(matchedData(req));
  try {
    const { rows } = await client.query(
      `SELECT o.createdat::date AS day,
              COALESCE(SUM(o.totalamount),0) AS income,
              COALESCE(SUM((SELECT SUM(oi.cost_price * oi.quantity) FROM orderitems oi WHERE oi.orderid = o.orderid)),0) AS cogs
       FROM orders o WHERE o.orderstatus NOT IN ('Failed','Cancelled') AND o.createdat::date BETWEEN $1 AND $2
       GROUP BY 1 ORDER BY 1`, [from, to]);
    sendCsv(res, `finance-${from}-to-${to}`, ['day', 'income', 'cogs', 'gross_profit'], rows.map(r => {
      const income = money(r.income), cogs = money(r.cogs);
      return [r.day, income.toFixed(2), cogs.toFixed(2), (income - cogs).toFixed(2)];
    }));
  } catch (err) { fail(res, err); }
});

router.get('/finance/inventory', async (_req: Request, res: Response) => {
  try {
    const r = (await client.query(
      `SELECT COUNT(*)::int AS products, COALESCE(SUM(stock),0)::int AS units,
              COALESCE(SUM(stock * cost_price),0) AS value,
              COUNT(*) FILTER (WHERE cost_price IS NULL)::int AS without_cost,
              COUNT(*) FILTER (WHERE stock < 0)::int AS negative
       FROM products WHERE archived_at IS NULL`)).rows[0];
    res.json({ products: Number(r.products), units: Number(r.units), value: money(r.value), withoutCost: Number(r.without_cost), negative: Number(r.negative) });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------------------ pre-orders
router.get('/preorders', async (_req: Request, res: Response) => {
  try {
    const rows = (await client.query(
      `SELECT o.orderid, o.createdat, o.orderstatus, o.totalamount, o.balance_due, o.balance_paid_at, o.balance_requested_at,
              o.preorder_release_date, u.username, u.email,
              (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.orderid = o.orderid) AS deposit_paid
       FROM orders o JOIN users u ON u.userid = o.userid
       WHERE o.is_preorder ORDER BY o.preorder_release_date NULLS LAST, o.orderid DESC LIMIT 200`)).rows.map(r => ({
      ...r, totalamount: money(r.totalamount), balance_due: money(r.balance_due), deposit_paid: money(r.deposit_paid),
    }));
    res.json({
      preorders: rows,
      totals: {
        open: rows.filter(r => Number(r.balance_due) > 0 && !r.balance_paid_at).length,
        balanceDue: rows.reduce((n, r) => n + (r.balance_paid_at ? 0 : Number(r.balance_due)), 0),
        paid: rows.filter(r => r.balance_paid_at).length,
      },
    });
  } catch (err) { fail(res, err); }
});
router.post('/orders/:id/balance-paid', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(
      `UPDATE orders SET balance_paid_amount = balance_due, balance_due = 0, balance_paid_at = now()
       WHERE orderid = $1 AND is_preorder AND balance_paid_at IS NULL RETURNING orderid`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'No pre-order balance is open for that order' });
    await client.query(`INSERT INTO order_status_history (orderid, status, note) SELECT orderid, orderstatus, 'Pre-order balance marked paid by staff' FROM orders WHERE orderid = $1`, [matchedData(req).id]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------------- abandoned checkouts
router.get('/abandoned-checkouts', async (_req: Request, res: Response) => {
  try {
    const [rows, totals] = await Promise.all([
      client.query(
        `SELECT a.id, a.userid, COALESCE(a.email, u.email) AS email, u.username, a.subtotal, a.items, a.last_activity, a.status
         FROM abandoned_checkouts a LEFT JOIN users u ON u.userid = a.userid
         WHERE a.status <> 'dismissed' ORDER BY a.last_activity DESC LIMIT 100`),
      client.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open,
                COALESCE(SUM(subtotal) FILTER (WHERE status = 'open'),0) AS potential,
                COUNT(*) FILTER (WHERE status = 'recovered')::int AS recovered
         FROM abandoned_checkouts WHERE last_activity > now() - interval '90 days'`),
    ]);
    res.json({ checkouts: rows.rows.map(r => ({ ...r, subtotal: money(r.subtotal) })), ...totals.rows[0], potential: money(totals.rows[0].potential) });
  } catch (err) { fail(res, err); }
});

router.post('/abandoned-checkouts/:id/dismiss', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`UPDATE abandoned_checkouts SET status = 'dismissed' WHERE id = $1 AND status = 'open'`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'That checkout is not open' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/abandoned-checkouts/:id/remind', checkSchema({ id: idParam }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const a = (await client.query(
      `SELECT a.id, a.status, a.email, COALESCE(a.email, u.email) AS to_email, COALESCE(u.promotional,false) AS promotional
       FROM abandoned_checkouts a LEFT JOIN users u ON u.userid = a.userid WHERE a.id = $1`, [matchedData(req).id])).rows[0];
    if (!a) return res.status(404).json({ error: 'Checkout not found' });
    if (a.status !== 'open') return res.status(409).json({ error: 'That checkout is no longer open' });
    if (!a.to_email) return res.status(409).json({ error: 'There is no email address to remind' });
    // Only people who agreed to marketing email are reminded.
    if (!a.promotional) return res.status(409).json({ error: 'This customer has not opted in to marketing email' });
    const link = `${siteUrl()}/cart-checkout`;
    await accountMail('abandoned_checkout', a.to_email, `Still thinking it over? Your ${storeName()} cart is saved`,
      `<p>You left some items in your cart at ${storeName()}.</p><p><a href="${link}">Finish your order</a> — we&rsquo;ll keep it waiting for you.</p>`);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
