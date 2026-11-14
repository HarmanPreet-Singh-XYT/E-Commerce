import { withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { getConfig } from './config';
import { REFUND_SHARE } from './sql';

/** Gathers matured, unsettled seller earnings into a draft run. Shared by the admin button and the scheduler. */
export const createSettlementRun = async (p: { from: string; to: string; by?: number | null }): Promise<{ runid: number; total: number; items: number }> => {
  if (String(p.to) < String(p.from)) throw new CheckoutError('INVALID', 'The end date must be after the start date');
  return withTransaction(async conn => {
    const items = (await conn.query(
      `SELECT oi.orderitemid, oi.seller_id, ROUND(oi.seller_earning * (1 - ${REFUND_SHARE}), 2) AS amount
       FROM orderitems oi
       JOIN orders o ON o.orderid = oi.orderid
       JOIN payments p ON p.orderid = oi.orderid
       JOIN products pr ON pr.productid = oi.productid
       WHERE oi.seller_id IS NOT NULL AND oi.seller_earning > 0
         AND o.orderstatus NOT IN ('Cancelled','Failed') AND oi.fulfilment_status = 'Delivered'
         AND oi.delivered_at::date BETWEEN $1 AND $2
         AND (pr.final_sale OR oi.delivered_at <= now() - make_interval(days => COALESCE(pr.return_window_days, $3)))
         AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.orderitemid = oi.orderitemid)
       ORDER BY oi.seller_id, oi.orderitemid`, [p.from, p.to, getConfig().returnWindowDays])).rows
      .filter(i => Number(i.amount) > 0);
    if (items.length === 0) throw new CheckoutError('INVALID_STATE', 'No matured, unsettled earnings in that period');
    const total = items.reduce((sum, i) => sum + Number(i.amount), 0);
    const run = await conn.query(
      `INSERT INTO settlement_runs (period_start, period_end, total, created_by) VALUES ($1,$2,$3,$4) RETURNING runid`,
      [p.from, p.to, total, p.by ?? null]);
    for (const i of items) {
      await conn.query(`INSERT INTO settlement_items (runid, seller_id, orderitemid, amount) VALUES ($1,$2,$3,$4)`,
        [run.rows[0].runid, i.seller_id, i.orderitemid, i.amount]);
    }
    return { runid: run.rows[0].runid as number, total, items: items.length };
  });
};
