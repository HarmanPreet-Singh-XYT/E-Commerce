import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { CheckoutError } from './errors';

type Db = Pool | PoolClient;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Store credit is the sum of the ledger, so every change is auditable and idempotent. */
export const creditBalance = async (db: Db, userid: number): Promise<number> =>
  round2(Number((await db.query(`SELECT COALESCE(SUM(amount), 0) AS n FROM credit_transactions WHERE userid = $1`, [userid])).rows[0].n));

/** Adds credit once per reference. Returns false when that reference was already used. */
export const addCredit = async (db: Db, userid: number, amount: number, reason: string, reference: string): Promise<boolean> => {
  const value = round2(amount);
  if (value === 0) return false;
  const r = await db.query(
    `INSERT INTO credit_transactions (userid, amount, reason, reference) VALUES ($1,$2,$3,$4)
     ON CONFLICT (userid, reference) DO NOTHING RETURNING creditid`, [userid, value, reason, reference]);
  return (r.rowCount ?? 0) > 0;
};

/** Takes credit for an order. Locks that customer's credit writes so two checkouts cannot spend the same balance. */
export const spendCredit = async (conn: PoolClient, userid: number, amount: number, orderid: number): Promise<void> => {
  const value = round2(amount);
  if (value <= 0) return;
  await conn.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`credit:${userid}`]);
  const balance = await creditBalance(conn, userid);
  if (balance + 0.001 < value) throw new CheckoutError('INVALID', 'Your store credit changed while you were checking out. Please refresh and try again.');
  await conn.query(
    `INSERT INTO credit_transactions (userid, amount, reason, reference) VALUES ($1,$2,'order_payment',$3)
     ON CONFLICT (userid, reference) DO NOTHING`, [userid, -value, `order-credit:${orderid}`]);
};

/** Gives back the credit that paid an order (cancel or full refund). Idempotent. */
export const restoreOrderCredit = async (conn: PoolClient, orderid: number): Promise<number> => {
  const o = (await conn.query(`SELECT userid, credit_amount FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o || Number(o.credit_amount) <= 0) return 0;
  const amount = round2(Number(o.credit_amount));
  await addCredit(conn, o.userid, amount, 'order_refund', `order-credit-refund:${orderid}`);
  return amount;
};

export const creditHistory = async (userid: number, limit = 50): Promise<{ amount: number; reason: string; reference: string; createdat: string }[]> =>
  (await client.query(
    `SELECT amount, reason, reference, createdat FROM credit_transactions WHERE userid = $1 ORDER BY creditid DESC LIMIT $2`,
    [userid, limit])).rows;
