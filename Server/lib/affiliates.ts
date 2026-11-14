import { createHash, randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { getConfig } from './config';

type Db = Pool | PoolClient;
const round2 = (n: number) => Math.round(n * 100) / 100;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Codes are lower-case, no punctuation, and short enough to type. */
export const normaliseCode = (value: unknown): string =>
  String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);

const makeCode = () => Array.from(randomBytes(8), b => ALPHABET[b % ALPHABET.length]).join('');

const hashIp = (ip: unknown) => createHash('sha256').update(`${String(ip ?? '')}|${process.env.API_SECRET ?? ''}`).digest('hex');

export interface Affiliate {
  affiliateid: number;
  userid: number;
  code: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  commission_percent: number | null;
  payout_details: string | null;
  decision_note: string | null;
  applied_at: string;
  decided_at: string | null;
}

export const affiliateForUser = async (userid: number, db: Db = client): Promise<Affiliate | undefined> =>
  (await db.query(`SELECT * FROM affiliates WHERE userid = $1`, [userid])).rows[0];

export const affiliateByCode = async (code: string, db: Db = client): Promise<Affiliate | undefined> =>
  (await db.query(`SELECT * FROM affiliates WHERE code = $1 AND status = 'approved'`, [normaliseCode(code)])).rows[0];

/** Applies once. A rejected applicant may try again; everyone else keeps their place (and their code). */
export const applyAffiliate = async (userid: number, payoutDetails?: string | null): Promise<Affiliate> => {
  const existing = await affiliateForUser(userid);
  if (existing && existing.status !== 'rejected') throw new CheckoutError('INVALID_STATE', 'You already have an affiliate application.');
  if (existing) {
    const r = await client.query(
      `UPDATE affiliates SET status = 'pending', payout_details = COALESCE($2, payout_details), decision_note = NULL,
              applied_at = now(), decided_at = NULL WHERE affiliateid = $1 RETURNING *`, [existing.affiliateid, payoutDetails ?? null]);
    return r.rows[0];
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const r = await client.query(
        `INSERT INTO affiliates (userid, code, payout_details) VALUES ($1,$2,$3) RETURNING *`,
        [userid, makeCode(), payoutDetails ?? null]);
      return r.rows[0];
    } catch (err: any) {
      // A code collision is vanishingly rare; any other unique violation is a real duplicate application.
      if (err.code !== '23505') throw err;
      if (attempt === 7) throw new CheckoutError('INVALID_STATE', 'Could not create a link code. Please try again.');
    }
  }
  throw new CheckoutError('INVALID_STATE', 'Could not create a link code. Please try again.');
};

/** Counts a visit from a referral link. Only approved affiliates get credit. */
export const recordAffiliateClick = async (p: { code: string; ip?: string; userAgent?: string; referer?: string }): Promise<boolean> => {
  const affiliate = await affiliateByCode(p.code);
  if (!affiliate) return false;
  await client.query(
    `INSERT INTO affiliate_clicks (affiliateid, code, ip_hash, user_agent, referer) VALUES ($1,$2,$3,$4,$5)`,
    [affiliate.affiliateid, affiliate.code, hashIp(p.ip), String(p.userAgent ?? '').slice(0, 255) || null, String(p.referer ?? '').slice(0, 255) || null]);
  return true;
};

/**
 * Attributes one order to an affiliate. First order only, never self-referral, and only goods count
 * (not shipping or tax). Repeating it for the same order is a no-op.
 */
export const recordAffiliateConversion = async (
  conn: PoolClient,
  p: { orderid: number; userid: number; code?: string | null; goodsTotal: number },
): Promise<{ affiliateid: number; commission: number } | null> => {
  const code = normaliseCode(p.code);
  if (!code) return null;
  const affiliate = await affiliateByCode(code, conn);
  if (!affiliate || affiliate.userid === p.userid) return null;
  const prior = await conn.query(`SELECT 1 FROM orders WHERE userid = $1 AND orderid <> $2 LIMIT 1`, [p.userid, p.orderid]);
  if (prior.rowCount) return null;
  const pct = Number(affiliate.commission_percent ?? getConfig().affiliateCommissionPercent);
  const commission = round2(Math.max(0, p.goodsTotal) * pct / 100);
  if (commission <= 0) return null;
  const inserted = await conn.query(
    `INSERT INTO affiliate_conversions (affiliateid, orderid, order_total, commission) VALUES ($1,$2,$3,$4)
     ON CONFLICT (orderid) DO NOTHING RETURNING conversionid`,
    [affiliate.affiliateid, p.orderid, round2(p.goodsTotal), commission]);
  await conn.query(`UPDATE orders SET affiliate_id = COALESCE(affiliate_id, $2), affiliate_code = COALESCE(affiliate_code, $3) WHERE orderid = $1`, [p.orderid, affiliate.affiliateid, affiliate.code]);
  if (!inserted.rowCount) return null;
  return { affiliateid: affiliate.affiliateid, commission };
};

/** An order that is paid or delivered makes its conversion payable. Idempotent. */
export const approveAffiliateConversion = async (orderid: number, db: Db = client): Promise<boolean> => {
  const r = await db.query(
    `UPDATE affiliate_conversions SET status = 'approved', approved_at = COALESCE(approved_at, now())
     WHERE orderid = $1 AND status = 'pending' RETURNING conversionid`, [orderid]);
  return (r.rowCount ?? 0) > 0;
};

/** Cancelling or fully refunding an unpaid conversion removes it from future payouts. Paid ones stay paid. */
export const cancelAffiliateConversion = async (orderid: number, db: Db = client): Promise<void> => {
  await db.query(`UPDATE affiliate_conversions SET status = 'cancelled' WHERE orderid = $1 AND status IN ('pending','approved')`, [orderid]);
};

export const approvePendingConversions = async (affiliateId: number): Promise<number> => {
  const r = await client.query(
    `UPDATE affiliate_conversions SET status = 'approved', approved_at = COALESCE(approved_at, now())
     WHERE affiliateid = $1 AND status = 'pending'`, [affiliateId]);
  return r.rowCount ?? 0;
};

/** Pays every approved, unpaid conversion for one affiliate. Refuses when there is nothing to pay. */
export const payAffiliate = async (
  affiliateId: number,
  p: { method: string; reference?: string; note?: string; by: number },
): Promise<{ payoutid: number; amount: number; conversions: number }> => {
  return withTransaction(async conn => {
    const affiliate = (await conn.query(`SELECT affiliateid FROM affiliates WHERE affiliateid = $1 FOR UPDATE`, [affiliateId])).rows[0];
    if (!affiliate) throw new CheckoutError('NOT_FOUND', 'Affiliate not found');
    const due = (await conn.query(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(commission), 0) AS total FROM affiliate_conversions
       WHERE affiliateid = $1 AND status = 'approved'`, [affiliateId])).rows[0];
    const amount = round2(Number(due.total));
    if (!due.n || amount <= 0) throw new CheckoutError('INVALID_STATE', 'There is nothing approved to pay.');
    const payout = await conn.query(
      `INSERT INTO affiliate_payouts (affiliateid, amount, method, reference, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING payoutid`,
      [affiliateId, amount, p.method, p.reference ?? null, p.note ?? null, p.by]);
    const payoutid = payout.rows[0].payoutid as number;
    await conn.query(
      `UPDATE affiliate_conversions SET status = 'paid', payoutid = $2 WHERE affiliateid = $1 AND status = 'approved'`, [affiliateId, payoutid]);
    return { payoutid, amount, conversions: Number(due.n) };
  });
};

export const affiliateStats = async (affiliateId: number): Promise<{
  clicks: number; clicks30: number; pending: number; approved: number; paid: number; cancelled: number;
  unpaid: number; earned: number;
}> => {
  const [clicks, conv] = await Promise.all([
    client.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE createdat > now() - interval '30 days')::int AS recent
       FROM affiliate_clicks WHERE affiliateid = $1`, [affiliateId]),
    client.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
              COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
              COUNT(*) FILTER (WHERE status = 'paid')::int AS paid,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
              COALESCE(SUM(commission) FILTER (WHERE status = 'approved'), 0) AS unpaid,
              COALESCE(SUM(commission) FILTER (WHERE status IN ('approved','paid')), 0) AS earned
       FROM affiliate_conversions WHERE affiliateid = $1`, [affiliateId]),
  ]);
  const c = conv.rows[0];
  return {
    clicks: clicks.rows[0].total, clicks30: clicks.rows[0].recent,
    pending: c.pending, approved: c.approved, paid: c.paid, cancelled: c.cancelled,
    unpaid: round2(Number(c.unpaid)), earned: round2(Number(c.earned)),
  };
};
