import { createHash } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { getConfig } from './config';
import { log } from './logger';

type Db = Pool | PoolClient;

/**
 * Order risk scoring.
 *
 * A rule-based score, not a black box: every point is explained in `reasons`, so an admin
 * can judge a flagged order themselves. The signals are the ones that actually precede
 * chargebacks on a small store — a burst of orders, repeated failed payments, brand-new
 * accounts spending a lot, and several accounts sharing one delivery address.
 *
 * Deliberately conservative: it flags and holds, and never cancels. A wrongly held order
 * is a support conversation; a wrongly cancelled one is a lost customer.
 */

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskResult {
  score: number;
  level: RiskLevel;
  reasons: string[];
  /** True when the store's threshold says this order should be held for review. */
  hold: boolean;
}

const hash = (v: string) => createHash('sha256').update(v).digest('hex');

/** The IP is hashed: it is only ever compared, so the raw address never needs storing. */
export const hashIp = (ip: string) => hash(`ip:${ip}`);

/** Orders in the last `minutes` from this customer, and from anyone sharing their address. */
const velocity = async (db: Db, orderid: number, userid: number, minutes: number) => {
  const recent = (await db.query(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(totalamount),0) AS total
     FROM orders
     WHERE (userid = $1 OR orderid = $3) AND createdat > LOCALTIMESTAMP - make_interval(mins => $2)
       AND orderstatus NOT IN ('Cancelled','Failed')`, [userid, minutes, orderid])).rows[0];
  return { count: Number(recent.n), total: Number(recent.total) };
};

const failedAttempts = async (db: Db, userid: number, minutes: number) =>
  Number((await db.query(
    `SELECT COUNT(*)::int AS n FROM payment_attempts
     WHERE userid = $1 AND outcome = 'failed' AND createdat > now() - make_interval(mins => $2)`, [userid, minutes])).rows[0].n);

/** How many other accounts have shipped to the same address. A classic drop-shipping fraud signal. */
const sharedAddress = async (db: Db, orderid: number) => {
  const row = (await db.query(
    `SELECT s.addressid, a.addressline1, a.postalcode FROM orders o
     LEFT JOIN shipping s ON s.orderid = o.orderid
     LEFT JOIN addresses a ON a.addressid = s.addressid
     WHERE o.orderid = $1`, [orderid])).rows[0];
  if (!row?.addressid) return 0;
  // Compared on the address text, not the id: each customer has their own address row.
  return Number((await db.query(
    `SELECT COUNT(DISTINCT o.userid)::int AS n
     FROM orders o JOIN shipping s ON s.orderid = o.orderid JOIN addresses a ON a.addressid = s.addressid
     WHERE lower(a.addressline1) = lower($1) AND COALESCE(a.postalcode,'') = COALESCE($2,'')
       AND o.orderid <> $3 AND o.orderstatus NOT IN ('Cancelled','Failed')`,
    [row.addressline1, row.postalcode, orderid])).rows[0]?.n ?? 0);
};

/** Account age in hours; a brand-new account placing a large order is worth a look. */
const accountAgeHours = async (db: Db, userid: number) =>
  Number((await db.query(
    `SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - createdat)) / 3600 AS hours FROM users WHERE userid = $1`, [userid])).rows[0]?.hours ?? 999);

/**
 * Scores one order. Every rule adds points and a human-readable reason; the total is
 * capped at 100 and bucketed into low/medium/high.
 */
export const assessOrder = async (db: Db, orderid: number): Promise<RiskResult> => {
  const cfg = getConfig();
  const order = (await db.query(
    `SELECT o.userid, o.totalamount, u.createdat FROM orders o JOIN users u ON u.userid = o.userid WHERE o.orderid = $1`, [orderid])).rows[0];
  if (!order) return { score: 0, level: 'low', reasons: [], hold: false };

  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => { score += points; reasons.push(reason); };

  const recent = await velocity(db, orderid, order.userid, 60);
  if (recent.count >= 5) add(35, `${recent.count} orders in the last hour`);
  else if (recent.count >= 3) add(20, `${recent.count} orders in the last hour`);

  // Several orders in a row at a high value is the shape of card testing.
  if (recent.count >= 3 && recent.total > 500) add(20, `${recent.count} orders worth ${recent.total.toFixed(2)} in an hour`);

  const failures = await failedAttempts(db, order.userid, 60);
  if (failures >= 5) add(40, `${failures} failed payments in the last hour`);
  else if (failures >= 3) add(25, `${failures} failed payments in the last hour`);

  const ageHours = await accountAgeHours(db, order.userid);
  if (ageHours < 1) add(15, 'Account created less than an hour ago');
  else if (ageHours < 24) add(8, 'Account created in the last day');

  if (ageHours < 24 && Number(order.totalamount) > 300) add(20, 'Large order from a new account');

  const shared = await sharedAddress(db, orderid);
  if (shared >= 3) add(30, `${shared} other accounts ship to the same address`);
  else if (shared >= 1) add(10, 'Another account ships to the same address');

  if (Number(order.totalamount) > 1000) add(10, 'Order over 1000');

  const capped = Math.min(100, score);
  const level: RiskLevel = capped >= cfg.riskHighThreshold ? 'high' : capped >= cfg.riskMediumThreshold ? 'medium' : 'low';
  return { score: capped, level, reasons, hold: capped >= cfg.riskHoldThreshold };
};

/**
 * Scores an order and records the result, then holds it when the store's threshold says so.
 * Called after an order is created, never inside the checkout transaction.
 */
export const trackRisk = (db: Db, orderid: number): void => {
  const p = recordRisk(db, orderid).catch(() => null).finally(() => pending.delete(p));
  pending.add(p);
};

export const recordRisk = async (db: Db, orderid: number): Promise<RiskResult | null> => {
  try {
    const result = await assessOrder(db, orderid);
    await db.query(
      `INSERT INTO order_risk (orderid, score, level, reasons) VALUES ($1,$2,$3,$4::jsonb)
       ON CONFLICT (orderid) DO UPDATE SET score = EXCLUDED.score, level = EXCLUDED.level, reasons = EXCLUDED.reasons`,
      [orderid, result.score, result.level, JSON.stringify(result.reasons)]);
    if (result.hold) {
      await db.query(
        `UPDATE orders SET held_at = now(),
                hold_reason = left($2, 200)
         WHERE orderid = $1 AND held_at IS NULL`,
        [orderid, `Risk score ${result.score}: ${result.reasons[0] ?? 'flagged for review'}`]);
      log.warn('order held for review', { orderid, score: result.score, reasons: result.reasons });
    }
    return result;
  } catch (err) {
    // Risk scoring must never break a completed checkout.
    log.error('risk scoring failed', err, { orderid });
    return null;
  }
};

const pending = new Set<Promise<unknown>>();

/**
 * Waits for scoring that was started fire-and-forget.
 *
 * Scoring runs after an order is committed and must never fail the order, so the promise is
 * not awaited by the caller. Tests and graceful shutdown need to know it has finished before
 * they truncate tables, or the two race and Postgres reports a deadlock.
 */
export const drainRiskScoring = async (): Promise<void> => { await Promise.all([...pending]); };

/** Records a payment attempt, for the velocity rules. Never stores a card number. */
export const recordAttempt = async (p: { userid?: number | null; fingerprint?: string | null; amount?: number | null; outcome: 'succeeded' | 'failed'; ip?: string | null }): Promise<void> => {
  try {
    await client.query(
      `INSERT INTO payment_attempts (userid, card_fingerprint, amount, outcome, ip_hash) VALUES ($1,$2,$3,$4,$5)`,
      [p.userid ?? null, p.fingerprint ? hash(p.fingerprint) : null, p.amount ?? null, p.outcome, p.ip ? hashIp(p.ip) : null]);
  } catch (err) {
    log.error('could not record a payment attempt', err);
  }
};

/** An admin has looked at a held order and decided what to do with it. */
export const reviewRisk = async (orderid: number, decision: 'approve' | 'hold' | 'cancel', by: number | undefined, note?: string): Promise<boolean> => {
  const exists = (await client.query(`SELECT 1 FROM order_risk WHERE orderid = $1`, [orderid])).rowCount;
  if (!exists) return false;
  if (decision === 'cancel') {
    // A cancel decision must actually cancel (and refund, when paid), not just record an opinion.
    const { cancelOrder } = await import('./orders');
    await cancelOrder(orderid, { by, note: note ?? 'Cancelled after risk review' });
  }
  await client.query(
    `UPDATE order_risk SET decision = $2, reviewed_by = $3, reviewed_at = now(), note = $4 WHERE orderid = $1`,
    [orderid, decision, by ?? null, note ?? null]);
  if (decision === 'approve') {
    // Releasing the hold is what lets the order progress to fulfilment.
    await client.query(`UPDATE orders SET held_at = NULL, hold_reason = NULL WHERE orderid = $1`, [orderid]);
  } else if (decision === 'hold') {
    await client.query(
      `UPDATE orders SET held_at = COALESCE(held_at, now()), hold_reason = COALESCE(hold_reason, left($2, 200)) WHERE orderid = $1`,
      [orderid, note ?? 'Held for review']);
  }
  return true;
};
