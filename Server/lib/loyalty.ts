import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';

type Db = Pool | PoolClient;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface LoyaltySettings {
  spend_per_point: number;
  point_value: number;
  min_redeem: number;
  expiry_days: number;
  silver_from: number;
  gold_from: number;
  platinum_from: number;
}

export const loyaltySettings = async (db: Db = client): Promise<LoyaltySettings> => {
  const r = (await db.query(`SELECT * FROM loyalty_settings WHERE id`)).rows[0];
  return {
    spend_per_point: Number(r.spend_per_point), point_value: Number(r.point_value), min_redeem: Number(r.min_redeem),
    expiry_days: Number(r.expiry_days), silver_from: Number(r.silver_from), gold_from: Number(r.gold_from), platinum_from: Number(r.platinum_from),
  };
};

/** Points that can be spent now (expired earning rows stop counting). */
export const loyaltyBalance = async (db: Db, userid: number): Promise<number> =>
  Number((await db.query(
    `SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_ledger
     WHERE userid = $1 AND (expires_at IS NULL OR expires_at > CURRENT_DATE)`, [userid])).rows[0].n);

export const loyaltyLifetime = async (db: Db, userid: number): Promise<number> =>
  Number((await db.query(`SELECT COALESCE(SUM(points), 0) AS n FROM loyalty_ledger WHERE userid = $1 AND points > 0`, [userid])).rows[0].n);

export const loyaltyTier = (lifetime: number, s: LoyaltySettings): { name: string; next: number | null; nextName: string | null } => {
  if (lifetime >= s.platinum_from) return { name: 'Platinum', next: null, nextName: null };
  if (lifetime >= s.gold_from) return { name: 'Gold', next: s.platinum_from, nextName: 'Platinum' };
  if (lifetime >= s.silver_from) return { name: 'Silver', next: s.gold_from, nextName: 'Gold' };
  return { name: 'Member', next: s.silver_from, nextName: 'Silver' };
};

/** Points earned by a paid order. Idempotent per order. */
export const awardLoyalty = async (conn: PoolClient, orderid: number): Promise<number> => {
  const o = (await conn.query(`SELECT userid, subtotal, discount_amount FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o) return 0;
  const s = await loyaltySettings(conn);
  const goods = Math.max(0, Number(o.subtotal) - Number(o.discount_amount));
  const points = Math.floor(goods / Math.max(0.01, s.spend_per_point));
  if (points <= 0) return 0;
  const r = await conn.query(
    `INSERT INTO loyalty_ledger (userid, points, reason, reference, expires_at)
     VALUES ($1,$2,'order_earned',$3, CURRENT_DATE + $4::int)
     ON CONFLICT (userid, reference) DO NOTHING RETURNING loyaltyid`,
    [o.userid, points, `order-points:${orderid}`, s.expiry_days]);
  if (r.rowCount) await conn.query(`UPDATE orders SET points_earned = $2 WHERE orderid = $1`, [orderid, points]);
  return r.rowCount ? points : 0;
};

/** Takes the points an order used. Locks that customer's loyalty writes so two checkouts cannot spend the same points. */
export const redeemLoyalty = async (conn: PoolClient, userid: number, points: number, orderid: number): Promise<void> => {
  if (points <= 0) return;
  await conn.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`loyalty:${userid}`]);
  const balance = await loyaltyBalance(conn, userid);
  if (balance < points) throw new Error('Loyalty points changed during checkout');
  await conn.query(
    `INSERT INTO loyalty_ledger (userid, points, reason, reference) VALUES ($1,$2,'order_redeemed',$3)
     ON CONFLICT (userid, reference) DO NOTHING`, [userid, -points, `order-points-redeem:${orderid}`]);
  await conn.query(`UPDATE orders SET points_used = $2 WHERE orderid = $1`, [orderid, points]);
};

/** Reverses both sides of an order's points on cancel or full refund. */
export const restoreOrderLoyalty = async (conn: PoolClient, orderid: number): Promise<void> => {
  const o = (await conn.query(`SELECT userid, points_used, points_earned FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o) return;
  if (Number(o.points_used) > 0) {
    await conn.query(
      `INSERT INTO loyalty_ledger (userid, points, reason, reference) VALUES ($1,$2,'order_refund',$3)
       ON CONFLICT (userid, reference) DO NOTHING`, [o.userid, Number(o.points_used), `order-points-refund:${orderid}`]);
  }
  if (Number(o.points_earned) > 0) {
    await conn.query(
      `INSERT INTO loyalty_ledger (userid, points, reason, reference, expires_at) VALUES ($1,$2,'order_reversed',$3,NULL)
       ON CONFLICT (userid, reference) DO NOTHING`, [o.userid, -Number(o.points_earned), `order-points-reverse:${orderid}`]);
  }
};

export const loyaltySummary = async (userid: number) => {
  const s = await loyaltySettings();
  const [balance, lifetime, history] = await Promise.all([
    loyaltyBalance(client, userid),
    loyaltyLifetime(client, userid),
    client.query(`SELECT points, reason, createdat, expires_at FROM loyalty_ledger WHERE userid = $1 ORDER BY loyaltyid DESC LIMIT 100`, [userid]),
  ]);
  return {
    balance, lifetime, settings: s, tier: loyaltyTier(lifetime, s),
    value: round2(balance * s.point_value), history: history.rows,
  };
};
