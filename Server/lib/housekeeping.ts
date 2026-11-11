import { client } from '../data/DB';
import { retryFailedEmails, sendCartReminder } from './mailer';
import { refreshRates } from './currency';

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
};

/** With FX_AUTO_REFRESH=on, keeps exchange rates current: at most one fetch every 12 hours, and a failed fetch leaves the old rates. */
export const refreshRatesIfDue = async (): Promise<number> => {
  if ((process.env.FX_AUTO_REFRESH ?? '').toLowerCase() !== 'on') return 0;
  const recent = await client.query(`SELECT 1 FROM currencies WHERE source = 'auto' AND updated_at > now() - interval '12 hours' LIMIT 1`);
  if (recent.rowCount) return 0;
  try { return (await refreshRates()).updated; } catch (err) { console.error('[housekeeping]: could not refresh exchange rates:', (err as Error).message); return 0; }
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
  } catch (err) {
    console.error('[housekeeping] failed', err);
  }
};
