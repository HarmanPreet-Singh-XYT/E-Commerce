import { client } from '../data/DB';
import { accountMail, sendCartReminder } from './mailer';

import { signUnsubscribeToken } from './auth';
import { siteUrl, storeName } from './store';
import { toCents } from './pricing';
import { formatMoney } from './money';

/**
 * Abandoned-cart recovery as a short sequence.
 *
 * The old behaviour was one email per cart state, which capped recovery at a single
 * nudge. This sends up to three, spaced out, and stops the moment the cart turns into an
 * order. The last step carries a discount when the store has one configured for it —
 * an incentive offered too early just trains people to wait for it.
 */

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Reads a store setting from the key/value table (not the env-backed TEXT_SETTINGS). */
const settingValue = async (key: string): Promise<string> => {
  try {
    return (await client.query(`SELECT value FROM settings WHERE key = $1`, [key])).rows[0]?.value ?? '';
  } catch {
    return '';
  }
};

/** Hours since the cart was last touched, per step. Overridable with the store setting. */
export const reminderHours = async (): Promise<number[]> => {
  const raw = await settingValue('cart_reminder_hours');
  if (raw) {
    const parsed = raw.split(',').map(x => Number(x.trim())).filter(n => Number.isFinite(n) && n > 0 && n <= 720);
    if (parsed.length) return parsed.sort((a, b) => a - b).slice(0, 5);
  }
  return [1, 24, 72];
};

/** The coupon offered on the last step, if the store set one. */
const incentiveCode = async (): Promise<string | null> => {
  const code = await settingValue('cart_reminder_coupon');
  return code && /^[A-Z0-9_-]{3,50}$/i.test(code) ? code.toUpperCase() : null;
};

export const renderReminder = (d: {
  username: string; userid: number; step: number; total: number; steps: number;
  items: { title: string; quantity: number; unit_price: number }[];
  coupon?: string | null;
}) => {
  const shop = siteUrl();
  const last = d.step >= d.steps;
  const heading = d.step === 1 ? 'Still thinking it over?' : last ? 'Last chance for your cart' : 'Your cart is still waiting';
  const unsubscribe = `${shop}/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(d.userid))}`;
  return {
    subject: d.step === 1 ? 'You left something in your cart' : last ? 'Last chance: your cart is about to be cleared' : 'Your cart is still waiting',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">${esc(heading)}</h2>
  <p>Hi ${esc(d.username)}, the items below are still in your cart.</p>
  <table style="width:100%;border-collapse:collapse">
    ${d.items.map(i => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.title)} &times; ${i.quantity}</td>
      <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${formatMoney(i.unit_price * i.quantity)}</td></tr>`).join('')}
    <tr><td style="padding-top:10px"><strong>Subtotal</strong></td><td style="padding-top:10px;text-align:right"><strong>${formatMoney(d.total)}</strong></td></tr>
  </table>
  ${d.coupon ? `<p style="margin-top:16px;padding:10px 14px;background:#f6f6f6;border-radius:6px">Use code <strong>${esc(d.coupon)}</strong> at checkout to save on this order.</p>` : ''}
  ${shop ? `<p style="margin-top:20px"><a href="${esc(shop)}/cart-checkout" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Complete your order</a></p>` : ''}
  <p style="color:#999;font-size:12px;margin-top:30px">You are receiving this because you opted in to offers and reminders from ${esc(storeName())}.
  <a href="${esc(unsubscribe)}" style="color:#666">Unsubscribe</a> in one click.</p>
</div>`,
  };
};

/**
 * Sends whichever step is due for each abandoned cart. Returns how many went out.
 *
 * A cart is "abandoned" while it is idle, opted in, not already converted, and its age
 * has passed the next step's threshold. A cart that is edited restarts at step 1, because
 * the customer's interest is clearly live again.
 */
export const sendCartSequence = async (opts: { maxAgeDays?: number; limit?: number } = {}): Promise<number> => {
  const hours = await reminderHours();
  const maxAge = `${opts.maxAgeDays ?? 14} days`;
  const coupon = await incentiveCode();

  const carts = (await client.query(
    `SELECT u.userid, u.email, u.username,
            MAX(c.updatedat) AS last_touched,
            -- Computed here against LOCALTIMESTAMP: cartitems.updatedat is a naive
            -- timestamp-without-time-zone, and mixing it with now() (which is timestamptz
            -- and gets converted by the driver) shifts the difference by the session
            -- offset, which made fresh carts look hours old.
            EXTRACT(EPOCH FROM (LOCALTIMESTAMP - MAX(c.updatedat))) / 3600 AS age_hours
     FROM users u
     JOIN cartitems c ON c.userid = u.userid
     LEFT JOIN cart_reminders r ON r.userid = u.userid
     WHERE u.promotional = true AND r.converted_at IS NULL
     GROUP BY u.userid, u.email, u.username
     HAVING MAX(c.updatedat) > LOCALTIMESTAMP - $1::interval
     ORDER BY MAX(c.updatedat) LIMIT $2`, [maxAge, opts.limit ?? 100])).rows;

  if (carts.length === 0) return 0;

  // Which steps have already gone out for each of these carts, for the cart state they
  // are in now. Done as one query and compared with a tolerance in Node: the cart is
  // re-read a moment later with a slightly different timestamp, so an exact SQL match
  // would send the same step twice.
  const sentRows = (await client.query(
    `SELECT s.userid, s.step, s.cart_updated_at
     FROM cart_reminder_steps s JOIN cartitems c ON c.userid = s.userid
     WHERE s.userid = ANY($1::int[]) AND ABS(EXTRACT(EPOCH FROM (s.cart_updated_at - c.updatedat))) < 60`,
    [carts.map((c: { userid: number }) => c.userid)])).rows;
  const stepsSent = new Map<number, Set<number>>();
  for (const r of sentRows) {
    const set = stepsSent.get(r.userid) ?? new Set<number>();
    set.add(Number(r.step));
    stepsSent.set(r.userid, set);
  }

  let sent = 0;
  for (const cart of carts) {
    const touched = new Date(cart.last_touched);
    const ageHours = Number(cart.age_hours);
    // The highest step already sent for this cart state.
    const alreadySent = Math.max(0, ...(stepsSent.get(cart.userid) ?? []));
    // The next step whose threshold has passed and which has not gone out yet.
    // Nothing left to send once the last step has gone out.
    if (alreadySent >= hours.length) continue;
    const nextStep = hours.findIndex((h, i) => i + 1 > alreadySent && ageHours >= h);
    if (nextStep === -1) continue;
    const step = nextStep + 1;

    // Only items that can still be bought; an all-sold-out cart is not worth an email.
    const items = (await client.query(
      `SELECT p.title, c.quantity, p.discount AS unit_price
       FROM cartitems c JOIN products p ON p.productid = c.productid
       WHERE c.userid = $1 AND p.stock > 0 AND p.archived_at IS NULL ORDER BY c.cartitemid`, [cart.userid])).rows
      .map(i => ({ title: i.title as string, quantity: Number(i.quantity), unit_price: Number(i.unit_price) }));
    if (items.length === 0) continue;

    const total = items.reduce((n, i) => n + i.unit_price * i.quantity, 0);
    const code = step === hours.length ? coupon : null;
    const mail = renderReminder({ username: cart.username, userid: cart.userid, step, steps: hours.length, total, items, coupon: code });
    const ok = await accountMail('cart_reminder', cart.email, mail.subject, mail.html);
    if (!ok) continue;

    await client.query(
      `INSERT INTO cart_reminder_steps (userid, step, cart_updated_at, coupon_code)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (userid, step) DO UPDATE SET cart_updated_at = EXCLUDED.cart_updated_at, sent_at = now(), coupon_code = EXCLUDED.coupon_code`,
      [cart.userid, step, touched, code]);
    await client.query(
      `INSERT INTO cart_reminders (userid, sent_at) VALUES ($1, now())
       ON CONFLICT (userid) DO UPDATE SET sent_at = now()`, [cart.userid]);
    sent++;
  }
  return sent;
};

/** Marks a customer's cart sequence as converted, so no further nudges go out. */
export const markCartRecovered = async (userid: number): Promise<void> => {
  await client.query(
    `INSERT INTO cart_reminders (userid, sent_at, converted_at) VALUES ($1, now(), now())
     ON CONFLICT (userid) DO UPDATE SET converted_at = now()`, [userid]).catch(() => {});
};

export { toCents };
