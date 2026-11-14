import { client } from '../data/DB';
import { accountMail, retryFailedEmails, sendCartReminder } from './mailer';
import { refreshRates } from './currency';
import { siteUrl } from './store';
import { pruneAnalytics } from './analytics';
import { getConfig } from './config';
import { createSettlementRun } from './settlements';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** Emails the balance request for pre-orders whose release date has arrived (once per order). */
export const requestPreorderBalances = async (): Promise<number> => {
  const due = (await client.query(
    `SELECT o.orderid, o.balance_due, u.email, u.username,
            (SELECT p.title FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = o.orderid LIMIT 1) AS title
     FROM orders o JOIN users u ON u.userid = o.userid
     WHERE o.is_preorder AND o.balance_due > 0 AND o.balance_paid_at IS NULL AND o.balance_requested_at IS NULL
       AND o.preorder_release_date IS NOT NULL AND o.preorder_release_date <= CURRENT_DATE
       AND o.orderstatus NOT IN ('Cancelled','Failed','Refunded')`)).rows;
  let sent = 0;
  for (const o of due) {
    const link = `${siteUrl()}/pay-balance/${o.orderid}`;
    const ok = await accountMail('preorder_balance', o.email, 'Your pre-order is ready: balance due',
      `<p>Hi ${esc(o.username)}, the balance for ${esc(o.title ?? 'your pre-order')} is now due.</p><p><a href="${link}">Pay the balance</a></p>`);
    if (ok) {
      await client.query(`UPDATE orders SET balance_requested_at = now() WHERE orderid = $1`, [o.orderid]);
      sent++;
    }
  }
  return sent;
};

/**
 * Emails opted-in customers whose cart has sat untouched for `idleHours`
 * (but not for longer than `maxAgeDays`). Each cart state gets one email:
 * touching the cart again re-arms it, nothing else does.
 */
export const sendCartReminders = async (opts: { idleHours?: number; maxAgeDays?: number } = {}): Promise<number> => {
  const idle = `${opts.idleHours ?? 24} hours`;
  const maxAge = `${opts.maxAgeDays ?? 7} days`;
  const due = await client.query(
    `SELECT u.userid, u.email, u.username
     FROM users u
     JOIN cartitems c ON c.userid = u.userid
     LEFT JOIN cart_reminders r ON r.userid = u.userid
     WHERE u.promotional = true
     GROUP BY u.userid, u.email, u.username, r.sent_at
     HAVING MAX(c.updatedat) < now() - $1::interval
        AND MAX(c.updatedat) > now() - $2::interval
        AND (r.sent_at IS NULL OR r.sent_at < MAX(c.updatedat))`, [idle, maxAge]);

  let sent = 0;
  for (const u of due.rows) {
    // Only items that can still be bought; an all-sold-out cart isn't worth an email.
    const items = (await client.query(
      `SELECT p.title, c.quantity, p.discount AS unit_price
       FROM cartitems c JOIN products p ON p.productid = c.productid
       WHERE c.userid = $1 AND p.stock > 0 AND p.archived_at IS NULL ORDER BY c.cartitemid`, [u.userid])).rows
      .map(i => ({ title: i.title, quantity: i.quantity, unit_price: Number(i.unit_price) }));
    if (items.length === 0) continue;
    if (await sendCartReminder({ userid: u.userid, username: u.username, email: u.email, items })) {
      await client.query(
        `INSERT INTO cart_reminders (userid, sent_at) VALUES ($1, now())
         ON CONFLICT (userid) DO UPDATE SET sent_at = now()`, [u.userid]);
      sent++;
    }
  }
  return sent;
};

/** Deletes rows that are only useful for a short window. */
export const prune = async (): Promise<void> => {
  // Unfinished payment snapshots (a PaymentIntent is long dead after 2 weeks).
  await client.query(`DELETE FROM checkout_sessions WHERE createdat < now() - interval '14 days'`);
  // Replay protection only needs to outlive Stripe's retry window (3 days).
  await client.query(`DELETE FROM stripe_events WHERE processed_at < now() - interval '30 days'`);
  await client.query(`DELETE FROM admin_audit_log WHERE createdat < now() - interval '2 years'`);
  await pruneAnalytics();
};

/** With FX_AUTO_REFRESH=on, keeps exchange rates current: at most one fetch every 12 hours, and a failed fetch leaves the old rates. */
export const refreshRatesIfDue = async (): Promise<number> => {
  if ((process.env.FX_AUTO_REFRESH ?? '').toLowerCase() !== 'on') return 0;
  const recent = await client.query(`SELECT 1 FROM currencies WHERE source = 'auto' AND updated_at > now() - interval '12 hours' LIMIT 1`);
  if (recent.rowCount) return 0;
  try { return (await refreshRates()).updated; } catch (err) { console.error('[housekeeping]: could not refresh exchange rates:', (err as Error).message); return 0; }
};

/** Creates a draft settlement run every N days when the store opted in; no-ops when there is nothing matured. */
export const runScheduledSettlements = async (): Promise<number> => {
  const days = getConfig().settlementScheduleDays;
  if (!days || days <= 0) return 0;
  const last = (await client.query(`SELECT max(createdat) AS last FROM settlement_runs`)).rows[0]?.last;
  if (last && new Date(last) > new Date(Date.now() - days * 86_400_000)) return 0;
  const to = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  try {
    await createSettlementRun({ from, to, by: null });
    return 1;
  } catch (err: any) {
    if (err?.code !== 'INVALID_STATE') throw err;
    return 0; // nothing matured in the period
  }
};

export const runHousekeeping = async (): Promise<void> => {
  try {
    await prune();
    const rates = await refreshRatesIfDue();
    if (rates) console.log(`[housekeeping]: updated ${rates} exchange rate(s)`);
    const retried = await retryFailedEmails();
    if (retried) console.log(`[housekeeping]: resent ${retried} email(s) that had failed`);
    if (process.env.CART_REMINDERS !== 'false') {
      const n = await sendCartReminders();
      if (n) console.log(`[housekeeping]: sent ${n} cart reminder(s)`);
    }
    const balances = await requestPreorderBalances();
    if (balances) console.log(`[housekeeping]: requested ${balances} pre-order balance(s)`);
    const settlement = await runScheduledSettlements();
    if (settlement) console.log('[housekeeping]: created a draft settlement run');
  } catch (err) {
    console.error('[housekeeping] failed', err);
  }
};
