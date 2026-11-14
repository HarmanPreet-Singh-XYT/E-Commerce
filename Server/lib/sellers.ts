import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { getConfig } from './config';
import { CheckoutError } from './errors';
import { requireVerified } from './account';
import { sendSellerMail, sellerLink } from './mailer';
import { REFUND_SHARE } from './sql';
import { getStripe } from './stripeClient';
import { toCents } from './pricing';

type Db = Pool | PoolClient;
export const round2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export type SellerStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed';

export interface ApplicationInput {
  company_name: string;
  business_description?: string;
  phone_number?: string;
  store_url?: string;
  payout_details?: string;
}

/** A signed-in, email-verified customer asks to sell. An admin decides. */
export const applyAsSeller = async (userid: number, a: ApplicationInput): Promise<number> => {
  await requireVerified(client, userid);
  const u = (await client.query(`SELECT username, email FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [userid])).rows[0];
  if (!u) throw new CheckoutError('NOT_FOUND', 'Account not found');
  if ((await client.query(`SELECT 1 FROM sellers WHERE userid = $1`, [userid])).rowCount) throw new CheckoutError('INVALID_STATE', 'You have already applied to sell.');
  const r = await client.query(
    `INSERT INTO sellers (company_name, name, email, phone_number, store_url, business_description, payout_details, password, join_date, userid, status, applied_at, terms_accepted_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_DATE,$9,'pending',now(),now()) RETURNING seller_id`,
    [a.company_name, u.username, u.email, a.phone_number ?? null, a.store_url ?? null, a.business_description ?? null, a.payout_details ?? null,
      bcrypt.hashSync(randomBytes(24).toString('hex'), 4), userid]);
  void sendSellerMail('seller_application', u.email, 'We received your seller application',
    `<h2 style="color:#111">Thanks for applying</h2><p>Hi ${esc(u.username)}, we have your application for <strong>${esc(a.company_name)}</strong>. We will email you as soon as it has been reviewed.</p>`).catch(() => {});
  return r.rows[0].seller_id;
};

const ALLOWED: Record<SellerStatus, SellerStatus[]> = {
  pending: ['approved', 'rejected'],
  approved: ['suspended'],
  suspended: ['approved'],
  rejected: ['approved'],
  closed: ['approved'],
};

/**
 * Admin decision on a seller. Suspending or rejecting takes their listings off sale (and remembers why);
 * approving a suspended seller puts back exactly those listings, not ones the seller or an admin hid for other reasons.
 */
export const setSellerStatus = async (sellerId: number, to: SellerStatus, note?: string): Promise<void> => {
  const s = await withTransaction(async conn => {
    const cur = (await conn.query(`SELECT seller_id, status, company_name, userid, email FROM sellers WHERE seller_id = $1 FOR UPDATE`, [sellerId])).rows[0];
    if (!cur) throw new CheckoutError('NOT_FOUND', 'Seller not found');
    if (!cur.userid) throw new CheckoutError('INVALID_STATE', 'This is a label-only seller without an account.');
    if (!ALLOWED[cur.status as SellerStatus].includes(to)) throw new CheckoutError('INVALID_STATE', `A ${cur.status} seller cannot be moved to ${to}`);
    await conn.query(`UPDATE sellers SET status = $2, decided_at = now(), decision_note = $3 WHERE seller_id = $1`, [sellerId, to, note ?? null]);
    if (to === 'suspended' || to === 'rejected' || to === 'closed') {
      await conn.query(`UPDATE products SET archived_at = now(), archive_reason = 'seller_suspended' WHERE seller_id = $1 AND archived_at IS NULL`, [sellerId]);
    } else if (to === 'approved') {
      await conn.query(`UPDATE products SET archived_at = NULL, archive_reason = NULL WHERE seller_id = $1 AND archive_reason = 'seller_suspended'`, [sellerId]);
    }
    return cur;
  });
  const to_ = s.email;
  if (!to_) return;
  const why = note ? `<p>Note from the store: ${esc(note)}</p>` : '';
  const mail = {
    approved: ['Your seller account is active', `<h2 style="color:#111">You can start selling</h2><p>${esc(s.company_name)} is approved.</p>${why}<p><a href="${esc(sellerLink('/seller'))}" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Open your dashboard</a></p>`],
    rejected: ['About your seller application', `<h2 style="color:#111">We could not approve your application</h2><p>Unfortunately ${esc(s.company_name)} was not approved.</p>${why}`],
    suspended: ['Your seller account has been suspended', `<h2 style="color:#111">Your account is suspended</h2><p>Your listings are hidden for now. You can still see and fulfil existing orders.</p>${why}`],
  }[to as 'approved'];
  if (mail) void sendSellerMail(`seller_${to}`, to_, mail[0], mail[1]).catch(() => {});
};

export interface Balance {
  /** Earned on orders not yet delivered, or delivered but still inside the return window. */
  pending: number;
  /** Delivered and past the return window, minus what has already been paid out. Negative = the seller owes the store (a refund after payout). */
  available: number;
  paidOut: number;
  /** Everything earned so far, after refunds. */
  lifetime: number;
  /** Spent on sponsored placements. */
  charges: number;
}

/**
 * Balances are computed from the order items rather than stored, so refunds and cancellations can never
 * leave a ledger out of step. A refund removes the same share of the earning that it removed from the payment.
 */
export const sellerBalance = async (sellerId: number, db: Db = client): Promise<Balance> => {
  const { rows } = await db.query(
    `WITH lines AS (
       SELECT oi.seller_earning * (1 - ${REFUND_SHARE}) AS earn,
              oi.fulfilment_status, oi.delivered_at,
              CASE WHEN pr.final_sale THEN 0 ELSE COALESCE(pr.return_window_days, $2) END AS win
       FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid JOIN payments p ON p.orderid = o.orderid
       JOIN products pr ON pr.productid = oi.productid
       WHERE oi.seller_id = $1 AND oi.seller_earning > 0 AND o.orderstatus NOT IN ('Cancelled','Failed') AND oi.fulfilment_status <> 'Cancelled')
     SELECT COALESCE(SUM(earn) FILTER (WHERE fulfilment_status <> 'Delivered' OR delivered_at > now() - make_interval(days => win)), 0) AS pending,
            COALESCE(SUM(earn) FILTER (WHERE fulfilment_status = 'Delivered' AND delivered_at <= now() - make_interval(days => win)), 0) AS matured,
            COALESCE(SUM(earn), 0) AS lifetime,
            (SELECT COALESCE(SUM(amount), 0) FROM seller_payouts WHERE seller_id = $1) AS paid,
            (SELECT COALESCE(SUM(amount), 0) FROM boost_charges WHERE seller_id = $1) AS charges
     FROM lines`,
    [sellerId, getConfig().returnWindowDays]);
  const r = rows[0];
  return {
    pending: round2(Number(r.pending)), available: round2(Number(r.matured) - Number(r.paid) - Number(r.charges)),
    paidOut: round2(Number(r.paid)), lifetime: round2(Number(r.lifetime)), charges: round2(Number(r.charges)),
  };
};

/** Records money a seller owes after a refund that landed following a payout. Never creates store credit. */
export const recordClawback = async (sellerId: number, p: { amount: number; note?: string; by: number }): Promise<{ payoutid: number }> => {
  const amount = round2(p.amount);
  if (amount <= 0) throw new CheckoutError('INVALID_STATE', 'Enter an amount above zero.');
  const out = await withTransaction(async conn => {
    const s = (await conn.query(`SELECT seller_id FROM sellers WHERE seller_id = $1 FOR UPDATE`, [sellerId])).rows[0];
    if (!s) throw new CheckoutError('NOT_FOUND', 'Seller not found');
    const bal = await sellerBalance(sellerId, conn);
    const owed = round2(Math.max(0, -bal.available));
    if (owed <= 0) throw new CheckoutError('INVALID_STATE', 'This seller does not owe the store anything.');
    if (amount > owed) throw new CheckoutError('INVALID_STATE', `This seller owes ${owed.toFixed(2)}; a clawback cannot be larger.`);
    const r = await conn.query(
      `INSERT INTO seller_payouts (seller_id, amount, method, reference, note, created_by)
       VALUES ($1,$2,'Adjustment','CLAWBACK',$3,$4) RETURNING payoutid`,
      [sellerId, -amount, p.note ?? 'Refund after payout', p.by]);
    return { payoutid: r.rows[0].payoutid as number };
  });
  return out;
};

/** Admin records money sent to a seller (bank transfer, PayPal, ...). Cannot exceed what is available. */
export const recordPayout = async (sellerId: number, p: { amount: number; method: string; reference?: string; note?: string; by: number; viaStripe?: boolean }): Promise<{ payoutid: number; reference?: string }> => {
  const out = await withTransaction(async conn => {
    const s = (await conn.query(`SELECT seller_id, company_name, email, userid, stripe_account_id, stripe_ready FROM sellers WHERE seller_id = $1 FOR UPDATE`, [sellerId])).rows[0];
    if (!s) throw new CheckoutError('NOT_FOUND', 'Seller not found');
    if (!s.userid) throw new CheckoutError('INVALID_STATE', 'This is a label-only seller without an account.');
    const amount = round2(p.amount);
    const bal = await sellerBalance(sellerId, conn);
    if (amount > bal.available) throw new CheckoutError('INVALID_STATE', `Only ${bal.available.toFixed(2)} is available to pay out.`);
    if (p.viaStripe && !(s.stripe_account_id && s.stripe_ready)) throw new CheckoutError('INVALID_STATE', 'This seller has not finished connecting their Stripe account.');
    const r = await conn.query(
      `INSERT INTO seller_payouts (seller_id, amount, method, reference, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING payoutid`,
      [sellerId, amount, p.viaStripe ? 'Stripe' : p.method, p.reference ?? null, p.note ?? null, p.by]);
    const payoutid = r.rows[0].payoutid as number;
    let reference = p.reference;
    if (p.viaStripe) {
      // Money first: if Stripe refuses (for example the store's balance is too low) this whole payout rolls back.
      const t = await getStripe().transfers.create(
        { amount: toCents(amount), currency: getConfig().currency, destination: s.stripe_account_id, transfer_group: `seller-${sellerId}`, metadata: { payoutid: String(payoutid), seller_id: String(sellerId) } },
        { idempotencyKey: `seller-payout-${payoutid}` });
      reference = t.id;
      await conn.query(`UPDATE seller_payouts SET reference = $2 WHERE payoutid = $1`, [payoutid, reference]);
    }
    return { payoutid, reference, s, amount };
  });
  if (out.s.email) void sendSellerMail('seller_payout', out.s.email, 'A payout is on its way',
    `<h2 style="color:#111">Payout recorded</h2><p>Hi ${esc(out.s.company_name)}, we paid out <strong>${out.amount.toFixed(2)}</strong> by ${esc(p.viaStripe ? 'Stripe' : p.method)}${out.reference ? ` (reference ${esc(out.reference)})` : ''}.</p>`).catch(() => {});
  return { payoutid: out.payoutid, reference: out.reference };
};

/** A seller leaves. Listings come off sale; orders, earnings and payouts stay on record, so the store can still settle up. */
export const closeSellerAccount = async (sellerId: number): Promise<void> => {
  await withTransaction(async conn => {
    const s = (await conn.query(`SELECT status FROM sellers WHERE seller_id = $1 FOR UPDATE`, [sellerId])).rows[0];
    if (!s || s.status !== 'approved') throw new CheckoutError('INVALID_STATE', 'Only an active seller account can be closed.');
    const open = await conn.query(
      `SELECT 1 FROM orderitems oi JOIN orders o ON o.orderid = oi.orderid
       WHERE oi.seller_id = $1 AND oi.fulfilment_status IN ('Pending','Shipped') AND o.orderstatus IN ('Pending','Confirmed','Processing','Shipped') LIMIT 1`, [sellerId]);
    if (open.rowCount) throw new CheckoutError('INVALID_STATE', 'You still have orders to ship or deliver. Finish or cancel them first.');
    await conn.query(`UPDATE sellers SET status = 'closed', decided_at = now(), decision_note = 'Closed by the seller' WHERE seller_id = $1`, [sellerId]);
    await conn.query(`UPDATE products SET archived_at = now(), archive_reason = 'seller_suspended' WHERE seller_id = $1 AND archived_at IS NULL`, [sellerId]);
  });
};
