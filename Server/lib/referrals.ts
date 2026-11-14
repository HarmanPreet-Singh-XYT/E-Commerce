import { randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { getConfig } from './config';
import { addCredit, creditBalance, creditHistory } from './credits';

type Db = Pool | PoolClient;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const round2 = (n: number) => Math.round(n * 100) / 100;
const makeCode = () => Array.from(randomBytes(8), b => ALPHABET[b % ALPHABET.length]).join('');

/** A customer's referral code, created the first time they open the referral page. */
export const referralCodeFor = async (userid: number, db: Db = client): Promise<string> => {
  const existing = (await db.query(`SELECT referral_code FROM users WHERE userid = $1`, [userid])).rows[0]?.referral_code;
  if (existing) return existing;
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = makeCode();
    try {
      const r = await db.query(`UPDATE users SET referral_code = $2 WHERE userid = $1 AND referral_code IS NULL RETURNING referral_code`, [userid, code]);
      if (r.rows[0]) return r.rows[0].referral_code;
      const current = (await db.query(`SELECT referral_code FROM users WHERE userid = $1`, [userid])).rows[0]?.referral_code;
      if (current) return current;
    } catch (err: any) {
      if (err.code !== '23505') throw err;
    }
  }
  throw new Error('Could not create a referral code');
};

/** Records who invited a new account. Self-referral and duplicate attribution are ignored. */
export const attributeReferral = async (userid: number, code: unknown): Promise<boolean> => {
  const clean = String(code ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
  if (clean.length < 3) return false;
  const referrer = (await client.query(`SELECT userid FROM users WHERE referral_code = $1`, [clean])).rows[0];
  if (!referrer || referrer.userid === userid) return false;
  const r = await client.query(
    `INSERT INTO referrals (referrer_userid, referred_userid, code) VALUES ($1,$2,$3)
     ON CONFLICT (referred_userid) DO NOTHING`, [referrer.userid, userid, clean]);
  return (r.rowCount ?? 0) > 0;
};

/**
 * Rewards both sides once, after the referred customer's first qualifying order is paid or delivered.
 * The pending row is locked so a webhook replay cannot pay twice.
 */
export const awardReferral = async (conn: PoolClient, orderid: number): Promise<boolean> => {
  const o = (await conn.query(`SELECT userid, subtotal, discount_amount FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o) return false;
  const goods = round2(Number(o.subtotal) - Number(o.discount_amount));
  const cfg = getConfig();
  if (goods < cfg.referralMinOrder) return false;
  const ref = (await conn.query(
    `SELECT * FROM referrals WHERE referred_userid = $1 AND status = 'pending' FOR UPDATE`, [o.userid])).rows[0];
  if (!ref) return false;
  await conn.query(`UPDATE referrals SET status = 'rewarded', qualified_at = now() WHERE referralid = $1`, [ref.referralid]);
  if (cfg.referralRewardCredit > 0) await addCredit(conn, ref.referrer_userid, cfg.referralRewardCredit, 'referral_reward', `referral-referrer:${ref.referralid}`);
  if (cfg.referralFriendCredit > 0) await addCredit(conn, ref.referred_userid, cfg.referralFriendCredit, 'referral_friend', `referral-friend:${ref.referralid}`);
  return true;
};

export const referralSummary = async (userid: number) => {
  const code = await referralCodeFor(userid);
  const [balance, referrals, history] = await Promise.all([
    creditBalance(client, userid),
    client.query(
      `SELECT r.referralid, r.status, r.createdat, r.qualified_at, u.username, u.email
       FROM referrals r JOIN users u ON u.userid = r.referred_userid
       WHERE r.referrer_userid = $1 ORDER BY r.referralid DESC LIMIT 100`, [userid]),
    creditHistory(userid),
  ]);
  return {
    code, balance, history,
    referrals: referrals.rows.map(r => ({ ...r, email: String(r.email ?? '').replace(/^(.).*(@.*)$/, '$1•••$2') })),
  };
};
