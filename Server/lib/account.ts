import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { deleteStripeCustomer } from './savedCards';
import bcrypt from 'bcrypt';
import { Pool, PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { passwordMatches } from './auth';
import { checkSecondFactor } from './secondFactor';
import { sendAccountDeleted, sendOtpEmail, sendVerificationEmail } from './mailer';

type Db = Pool | PoolClient;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const VERIFY_HOURS = 24;

/** Creates a fresh single-use verification token (replacing any earlier one) and emails it. */
export const issueEmailVerification = async (userid: number): Promise<boolean> => {
  const token = randomBytes(32).toString('base64url');
  const { rows } = await client.query(
    `UPDATE users SET email_verify_hash = $2, email_verify_expires = now() + ($3 || ' hours')::interval
     WHERE userid = $1 AND email_verified_at IS NULL RETURNING email, username`, [userid, sha(token), String(VERIFY_HOURS)]);
  if (!rows[0]) return false; // already verified (or gone)
  return sendVerificationEmail(rows[0].email, rows[0].username, token);
};

/** Consumes a token. Returns false for unknown, used or expired tokens (indistinguishable on purpose). */
export const confirmEmail = async (token: string): Promise<boolean> => {
  const r = await client.query(
    `UPDATE users SET email_verified_at = now(), signup_unconfirmed = false, email_verify_hash = NULL, email_verify_expires = NULL
     WHERE email_verify_hash = $1 AND email_verify_expires > now() AND email_verified_at IS NULL RETURNING userid`, [sha(token)]);
  return (r.rowCount ?? 0) > 0;
};

/** Orders require a confirmed email, so a typo'd address can't silently swallow every receipt. */
export const requireVerified = async (db: Db, userid: number): Promise<void> => {
  const { rows } = await db.query(`SELECT email_verified_at FROM users WHERE userid = $1`, [userid]);
  if (!rows[0]?.email_verified_at) {
    throw new CheckoutError('EMAIL_NOT_VERIFIED', 'Please confirm your email address before placing an order. We sent you a link when you signed up.');
  }
};

/** Everything we hold about a customer, for the "download my data" request. */
export const exportAccount = async (userid: number) => {
  const q = (sql: string) => client.query(sql, [userid]).then(r => r.rows);
  const [profile] = await q(`SELECT userid, username, email, mobile_number, dob, role, promotional, createdat, email_verified_at FROM users WHERE userid = $1`);
  return {
    exportedAt: new Date().toISOString(),
    profile,
    addresses: await q(`SELECT addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, is_default FROM addresses WHERE userid = $1 AND deleted_at IS NULL`),
    orders: await q(`SELECT o.orderid, o.createdat, o.orderstatus, o.totalamount, o.subtotal, o.discount_amount, o.tax_amount, o.coupon_code,
                            (SELECT json_agg(json_build_object('product', p.title, 'quantity', oi.quantity, 'unit_price', oi.unit_price))
                             FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = o.orderid) AS items
                     FROM orders o WHERE o.userid = $1 ORDER BY o.createdat`),
    reviews: await q(`SELECT productid, rating, title, comment, createdat FROM reviews WHERE userid = $1`),
    wishlist: await q(`SELECT productid, addedat FROM wishlistitems WHERE userid = $1`),
    cart: await q(`SELECT productid, quantity FROM cartitems WHERE userid = $1`),
    returns: await q(`SELECT orderid, reason, status, createdat FROM return_requests WHERE userid = $1`),
    coupons: await q(`SELECT c.code, uc.usedat FROM usercoupons uc JOIN coupons c ON c.couponid = uc.couponid WHERE uc.userid = $1`),
    quotes: await q(`SELECT quoteid, productid, quantity, message, status, offered_price, createdat FROM quotes WHERE userid = $1 ORDER BY createdat`),
    newsletter: await q(`SELECT s.status, s.subscribed_at, s.unsubscribed_at FROM newsletter_subscribers s JOIN users u ON lower(u.email) = lower(s.email) WHERE u.userid = $1`),
  };
};

/**
 * Deletes an account on request. Personal data is erased; orders, payments and
 * invoices stay (tax law) but are detached from the person: the user row is
 * anonymised in place so foreign keys keep working. Reviews stay too, now
 * attributed to "Deleted user", so product ratings don't silently change. Refuses while an order is
 * still in flight, so nothing is lost mid-delivery.
 */
export const deleteAccount = async (userid: number, proof: { password?: string; otp?: string; code?: string }): Promise<void> => {
  const u = (await client.query(`SELECT password, otp, otp_attempts, totp_enabled_at FROM users WHERE userid = $1 AND deleted_at IS NULL`, [userid])).rows[0];
  if (!u) throw new CheckoutError('FORBIDDEN', 'Password is incorrect');
  if (proof.otp) {
    // Accounts created with Google have no password of their own, so a code emailed to them proves it is them.
    const [code, expiry] = String(u.otp ?? '').split(':');
    const given = Buffer.from(proof.otp);
    const ok = !!code && u.otp_attempts < 5 && code.length === given.length && timingSafeEqual(Buffer.from(code), given) && Date.now() <= Number(expiry);
    if (!ok) {
      await client.query(`UPDATE users SET otp_attempts = otp_attempts + 1 WHERE userid = $1`, [userid]);
      throw new CheckoutError('FORBIDDEN', 'That code is incorrect or has expired');
    }
    await client.query(`UPDATE users SET otp = NULL, otp_attempts = 0 WHERE userid = $1`, [userid]);
  } else if (!proof.password || !(await passwordMatches(proof.password, u.password))) throw new CheckoutError('FORBIDDEN', 'Password is incorrect');
  // Two-step sign-in is not bypassed by a stolen session and password.
  if (u.totp_enabled_at) {
    if (!proof.code || !(await checkSecondFactor(userid, proof.code))) {
      throw new CheckoutError('FORBIDDEN', 'Enter the code from your authenticator app.', { code: 'TWO_FACTOR_REQUIRED' });
    }
  }
  await eraseAccount(userid);
};

/** Emails the signed-in customer a six-digit code (valid 5 minutes) that can stand in for the password when deleting the account. */
export const sendDeletionCode = async (userid: number): Promise<void> => {
  const u = (await client.query(`SELECT email, username FROM users WHERE userid = $1 AND deleted_at IS NULL AND NOT is_guest`, [userid])).rows[0];
  if (!u) throw new CheckoutError('NOT_FOUND', 'Account not found');
  const code = Array.from({ length: 6 }, () => randomInt(0, 10)).join('');
  await client.query(`UPDATE users SET otp = $2, otp_attempts = 0 WHERE userid = $1`, [userid, `${code}:${Date.now() + 5 * 60 * 1000}`]);
  await sendOtpEmail(u.email, u.username, code);
};

/** The erasure itself, shared by the customer's own request (after a password check) and an admin acting on their behalf. */
export const eraseAccount = async (userid: number): Promise<void> => {
  const u = (await client.query(`SELECT email, username, role, stripe_customer_id FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [userid])).rows[0];
  if (!u) throw new CheckoutError('NOT_FOUND', 'Account not found');
  if (u.role === 'admin' || u.role === 'support') throw new CheckoutError('INVALID_STATE', 'Staff accounts must be demoted before they can be deleted');
  if ((await client.query(`SELECT 1 FROM sellers WHERE userid = $1`, [userid])).rowCount) {
    throw new CheckoutError('INVALID_STATE', 'This account has a seller profile. Please contact support to close your seller account first.');
  }
  const open = await client.query(
    `SELECT 1 FROM orders WHERE userid = $1 AND orderstatus IN ('Pending','Confirmed','Processing','Shipped') LIMIT 1`, [userid]);
  if (open.rowCount) throw new CheckoutError('INVALID_STATE', 'You have orders that are still being fulfilled. Please wait until they are delivered or cancel them first.');

  await withTransaction(async conn => {
    for (const table of ['addresses', 'cartitems', 'wishlistitems', 'usercoupons', 'savedpaymentcards', 'cart_reminders', 'return_requests']) {
      await conn.query(`DELETE FROM ${table} WHERE userid = $1`, [userid]);
    }
    await conn.query(`DELETE FROM checkout_sessions WHERE userid = $1`, [userid]);
    // Marketing and messaging records keyed by the address, not the user id.
    await conn.query(`DELETE FROM newsletter_subscribers WHERE lower(email) = lower($1)`, [u.email]);
    await conn.query(`DELETE FROM abandoned_checkouts WHERE userid = $1 OR lower(email) = lower($2)`, [userid, u.email]);
    await conn.query(`UPDATE email_log SET recipient = 'deleted@deleted.invalid', payload = NULL WHERE lower(recipient) = lower($1)`, [u.email]);
    await conn.query(`UPDATE quotes SET email = 'deleted@deleted.invalid', userid = NULL, message = NULL WHERE userid = $1 OR lower(email) = lower($2)`, [userid, u.email]);
    await conn.query(
      `UPDATE email_campaign_recipients SET email = 'deleted-' || recipientid || '@deleted.invalid', userid = NULL
       WHERE userid = $1 OR lower(email) = lower($2)`, [userid, u.email]);
    await conn.query(`UPDATE admin_audit_log SET body = NULL WHERE body IS NOT NULL AND body::text ILIKE '%' || $1 || '%'`, [u.email]);
    await conn.query(
      `UPDATE users SET username = 'Deleted user', email = $2, password = $3, mobile_number = $4, dob = '0000-00-00',
              otp = NULL, otp_attempts = 0, promotional = false, creation_ip = NULL, update_ip = NULL,
              email_verify_hash = NULL, email_verify_expires = NULL, deleted_at = now(),
              token_version = token_version + 1, stripe_customer_id = NULL,
              totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_recovery = NULL
       WHERE userid = $1`,
      [userid, `deleted-${userid}@deleted.invalid`, bcrypt.hashSync(randomBytes(24).toString('hex'), 4), String(userid).padStart(10, '0').slice(-10)]);
  });
  await deleteStripeCustomer(u.stripe_customer_id); // takes their saved cards with it
  await sendAccountDeleted(u.email, u.username);
};
