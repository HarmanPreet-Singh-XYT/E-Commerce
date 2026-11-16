import nodemailer, { Transporter } from 'nodemailer';
import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { notificationEnabled, notifyAdmins, sendOrderSms } from './notifications';
import { signTrackToken } from './auth';
import { formatMoney } from './money';
import { trackingUrl } from './carriers';
import { signUnsubscribeToken } from './auth';
import { siteUrl, storeName, supportEmail } from './store';
import { LIVE_ITEM } from './sql';
import { baseCode, formatIn } from './currency';
import { getConfig } from './config';

type Db = Pool | PoolClient;

export type EmailTemplate =
  | 'order_confirmation' | 'order_shipped' | 'order_delivered' | 'order_cancelled'
  | 'refund_issued' | 'payment_failed' | 'return_update' | 'items_cancelled' | 'order_updated';

export interface OrderEmailData {
  orderid: number;
  username: string;
  email: string;
  total: number;
  /** Set when the customer paid in a currency other than the store's: what they were charged and the rate. */
  charged?: { text: string; rate: number; code: string };
  status: string;
  trackingnumber?: string | null;
  carrier?: string | null;
  items: { title: string; quantity: number; unit_price: number }[];
  extra?: Record<string, string | number>;
  /** Link to follow the order without an account (guest orders). */
  trackUrl?: string;
}

let transport: Transporter | null | undefined;
const pending = new Set<Promise<unknown>>();

/** Test hook: inject a transport (or null to force "not configured"). */
export const setTransport = (t: Transporter | null | undefined) => { transport = t; };

const getTransport = (): Transporter | null => {
  if (transport !== undefined) return transport;
  if (!process.env.SMTP_HOST) return (transport = null);
  return (transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  }));
};

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const money = (n: number) => formatMoney(n);

const shell = (title: string, intro: string, d: OrderEmailData, extraHtml = '') => `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">${esc(title)}</h2>
  <p>Hi ${esc(d.username)},</p>
  <p>${intro}</p>
  <p style="color:#666">Order <strong>#${d.orderid}</strong></p>
  <table style="width:100%;border-collapse:collapse">
    ${d.items.map(i => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.title)} &times; ${i.quantity}</td>
      <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${money(i.unit_price * i.quantity)}</td></tr>`).join('')}
    <tr><td style="padding-top:10px"><strong>Total</strong></td><td style="padding-top:10px;text-align:right"><strong>${money(d.total)}</strong></td></tr>${d.charged ? `<tr><td style="color:#555">Charged in ${esc(d.charged.code)}</td><td style="text-align:right;color:#555">${esc(d.charged.text)}</td></tr>` : ''}
  </table>
  ${extraHtml}
  ${d.trackUrl ? `<p style="margin-top:20px"><a href="${esc(d.trackUrl)}" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Track your order</a></p>` : ''}
  <p style="color:#999;font-size:12px;margin-top:30px">${esc(storeName())}</p>
</div>`;

const TEMPLATES: Record<EmailTemplate, (d: OrderEmailData) => { subject: string; html: string }> = {
  order_confirmation: d => ({
    subject: `Order #${d.orderid} confirmed`,
    html: shell('Thanks for your order', 'We have received your order and will start processing it shortly.', d),
  }),
  order_shipped: d => ({
    subject: `Order #${d.orderid} has shipped`,
    html: shell('Your order is on its way', 'Good news, your order has shipped.', d,
      d.trackingnumber ? `<p>${d.carrier ? `${esc(d.carrier)} tracking number` : 'Tracking number'}: <strong>${esc(d.trackingnumber)}</strong>${trackingUrl(d.carrier, d.trackingnumber) ? ` &middot; <a href="${esc(trackingUrl(d.carrier, d.trackingnumber)!)}">Track with ${esc(d.carrier!)}</a>` : ''}</p>` : ''),
  }),
  order_delivered: d => ({
    subject: `Order #${d.orderid} delivered`,
    html: shell('Your order was delivered', 'Your order has been delivered. We hope you love it!', d),
  }),
  order_cancelled: d => ({
    subject: `Order #${d.orderid} cancelled`,
    html: shell('Your order was cancelled', 'Your order has been cancelled. Any payment taken will be refunded.', d),
  }),
  refund_issued: d => ({
    subject: `Refund issued for order #${d.orderid}`,
    html: shell('Refund issued', `We have refunded <strong>${money(Number(d.extra?.refunded ?? d.total))}</strong> to your original payment method. It can take 5-10 business days to appear.`, d),
  }),
  payment_failed: d => ({
    subject: `Payment failed for order #${d.orderid}`,
    html: shell('Payment failed', 'We could not process your payment, so the order was not placed. You have not been charged.', d),
  }),
  items_cancelled: d => ({
    subject: `Part of order #${d.orderid} was cancelled`,
    html: shell('Part of your order was cancelled', `The seller could not supply <strong>${esc(d.extra?.cancelled ?? 'some items')}</strong>${d.extra?.reason ? ` (${esc(d.extra.reason)})` : ''}, so ${Number(d.extra?.refunded ?? 0) > 0 ? `we have refunded <strong>${money(Number(d.extra?.refunded))}</strong> to your original payment method` : 'you will not be charged for them'}. The rest of your order is on its way.`, d),
  }),
  order_updated: d => ({
    subject: `Order #${d.orderid} was updated`,
    html: shell('Your order was updated', `We have changed the items on your order.${d.extra?.previousTotal && d.extra?.total ? ` The total is now <strong>${money(Number(d.extra.total))}</strong> (it was ${money(Number(d.extra.previousTotal))}).` : ''}`, d),
  }),
  return_update: d => ({
    subject: `Return update for order #${d.orderid}`,
    html: shell('Return update', `Your return request is now <strong>${esc(d.extra?.returnStatus ?? '')}</strong>.${d.extra?.note ? ` Note from our team: ${esc(d.extra.note)}` : ''}`, d),
  }),
};

export const renderTemplate = (template: EmailTemplate, data: OrderEmailData) => TEMPLATES[template](data);

const logEmail = async (recipient: string, template: string, subject: string, status: 'sent' | 'failed' | 'skipped', error?: string, payload?: unknown) => {
  try {
    // A failed (or skipped) email that can be rebuilt is queued for another try.
    await client.query(
      `INSERT INTO email_log (recipient, template, subject, status, error, payload, next_retry_at)
       VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $4::varchar = 'failed' AND $6::jsonb IS NOT NULL THEN now() + interval '15 minutes' END)`,
      [recipient, template, subject, status, error ?? null, payload === undefined ? null : JSON.stringify(payload)],
    );
  } catch (e) {
    console.error('email_log write failed', e);
  }
};

/** Sends one templated email. Never throws: mail trouble must not fail an order. */
export const sendTemplate = async (template: EmailTemplate, data: OrderEmailData): Promise<'sent' | 'failed' | 'skipped'> => {
  const { subject, html } = renderTemplate(template, data);
  const t = getTransport();
  const payload = { template, data };
  if (!t) {
    await logEmail(data.email, template, subject, 'skipped', undefined, payload);
    return 'skipped';
  }
  try {
    await t.sendMail({
      from: `"${storeName()}" <${process.env.SMTP_USER}>`,
      to: data.email, subject, html,
    });
    await logEmail(data.email, template, subject, 'sent');
    return 'sent';
  } catch (err) {
    await logEmail(data.email, template, subject, 'failed', (err as Error).message, payload);
    return 'failed';
  }
};

export const MAX_EMAIL_ATTEMPTS = 5;

/**
 * Sends a logged order email again, on the same log row. Only emails that kept their payload can be resent
 * (order emails); account and reminder emails are not, because they carry one-time codes and links.
 */
export const resendEmail = async (emailid: number): Promise<'sent' | 'failed' | 'skipped' | 'unavailable'> => {
  const row = (await client.query(`SELECT emailid, status, payload, attempts FROM email_log WHERE emailid = $1`, [emailid])).rows[0];
  if (!row || !row.payload?.template || row.status === 'sent') return 'unavailable';
  const { subject, html } = renderTemplate(row.payload.template, row.payload.data);
  const t = getTransport();
  if (!t) return 'skipped';
  try {
    await t.sendMail({ from: `"${storeName()}" <${process.env.SMTP_USER}>`, to: row.payload.data.email, subject, html });
    await client.query(`UPDATE email_log SET status = 'sent', error = NULL, attempts = attempts + 1, next_retry_at = NULL WHERE emailid = $1`, [emailid]);
    return 'sent';
  } catch (err) {
    // Backs off 30 min, 1 h, 2 h, ... and stops after MAX_EMAIL_ATTEMPTS tries (an admin can still resend by hand).
    await client.query(
      `UPDATE email_log SET status = 'failed', error = $2, attempts = attempts + 1,
              next_retry_at = CASE WHEN attempts + 1 < $3 THEN now() + make_interval(mins => 15 * (2 ^ attempts)::int) END WHERE emailid = $1`,
      [emailid, (err as Error).message, MAX_EMAIL_ATTEMPTS]);
    return 'failed';
  }
};

/** Retries failed order emails whose wait is over. Returns how many went out. */
export const retryFailedEmails = async (limit = 25): Promise<number> => {
  if (!getTransport()) return 0;
  const due = (await client.query(
    `SELECT emailid FROM email_log WHERE status = 'failed' AND payload IS NOT NULL AND attempts < $2 AND next_retry_at <= now() ORDER BY next_retry_at LIMIT $1`,
    [limit, MAX_EMAIL_ATTEMPTS])).rows;
  let sent = 0;
  for (const r of due) if ((await resendEmail(r.emailid)) === 'sent') sent++;
  return sent;
};

/** "€42.75" and the rate, for an order paid in another currency; nothing for one paid in the store's own. */
const chargedLine = (pay: { currency: string | null; fx_rate: string | number | null; charge_minor: string | number | null } | null) => {
  if (!pay?.currency || pay.charge_minor === null || pay.fx_rate === null || pay.currency.trim() === baseCode()) return undefined;
  const code = pay.currency.trim();
  const units = code === 'JPY' ? Number(pay.charge_minor) : Number(pay.charge_minor) / 100;
  return { text: formatIn(units, code), rate: Number(pay.fx_rate), code };
};

export const loadOrderEmailData = async (db: Db, orderid: number): Promise<OrderEmailData | null> => {
  const o = await db.query(
    `SELECT o.orderid, o.totalamount, o.orderstatus, u.username, COALESCE(o.contact_email, u.email) AS email, (o.contact_email IS NOT NULL) AS is_guest,
            (SELECT s.trackingnumber FROM shipping s WHERE s.orderid = o.orderid LIMIT 1) AS trackingnumber,
            (SELECT s.carrier FROM shipping s WHERE s.orderid = o.orderid LIMIT 1) AS carrier,
            (SELECT row_to_json(x) FROM (SELECT p.currency, p.fx_rate, p.charge_minor FROM payments p WHERE p.orderid = o.orderid LIMIT 1) x) AS pay
     FROM orders o JOIN users u ON u.userid = o.userid WHERE o.orderid = $1`, [orderid]);
  if (!o.rows[0]) return null;
  const items = await db.query(
    `SELECT p.title, oi.quantity, COALESCE(oi.unit_price, p.discount) AS unit_price
     FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND ${LIVE_ITEM}`, [orderid]);
  const r = o.rows[0];
  return {
    orderid: r.orderid, username: r.username, email: r.email, total: Number(r.totalamount),
    status: r.orderstatus, trackingnumber: r.trackingnumber, carrier: r.carrier,
    ...(chargedLine(r.pay) ? { charged: chargedLine(r.pay) } : {}),
    trackUrl: r.is_guest ? `${siteUrl()}/track/${signTrackToken(orderid)}` : undefined,
    items: items.rows.map(i => ({ title: i.title, quantity: i.quantity, unit_price: Number(i.unit_price) })),
  };
};

/**
 * Fire-and-forget notification for an order. Tracked so tests (and graceful
 * shutdown) can await outstanding sends via drainEmails().
 */
export const notifyOrder = (template: EmailTemplate, orderid: number, extra?: OrderEmailData['extra']): void => {
  const p = (async () => {
    const data = await loadOrderEmailData(client, orderid);
    if (data && await notificationEnabled(template, 'email')) await sendTemplate(template, { ...data, extra });
    if (template === 'order_confirmation') {
      await notifySellersOfOrder(orderid);
      await notifyLowStock(orderid);
      await notifyAdmins({ title: `New order #${orderid}`, body: data ? `${data.username ?? 'A customer'} placed an order.` : undefined, link: `/admin/orders/${orderid}` });
    }
    await sendOrderSms(orderid, template);
  })()
    .catch(err => console.error(`notifyOrder(${template}, ${orderid}) failed`, err))
    .finally(() => pending.delete(p));
  pending.add(p);
};

export const drainEmails = async (): Promise<void> => { await Promise.all([...pending]); };

// ------------------------------------------------------- abandoned cart

export interface CartReminderData {
  userid?: number;
  username: string;
  email: string;
  items: { title: string; quantity: number; unit_price: number }[];
}

export const renderCartReminder = (d: CartReminderData) => {
  const shop = process.env.NEXT_PUBLIC_DOMAIN || process.env.FRONTEND_SERVER_ORIGIN || '';
  const total = d.items.reduce((s, i) => s + i.unit_price * i.quantity, 0);
  return {
    subject: 'You left something in your cart',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">Still thinking it over?</h2>
  <p>Hi ${esc(d.username)}, the items below are waiting in your cart.</p>
  <table style="width:100%;border-collapse:collapse">
    ${d.items.map(i => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(i.title)} &times; ${i.quantity}</td>
      <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${money(i.unit_price * i.quantity)}</td></tr>`).join('')}
    <tr><td style="padding-top:10px"><strong>Subtotal</strong></td><td style="padding-top:10px;text-align:right"><strong>${money(total)}</strong></td></tr>
  </table>
  ${shop ? `<p style="margin-top:20px"><a href="${esc(shop)}/cart-checkout" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Complete your order</a></p>` : ''}
  <p style="color:#999;font-size:12px;margin-top:30px">You're receiving this because you opted in to offers and reminders from ${esc(storeName())}. ${d.userid && siteUrl() ? `<a href="${esc(siteUrl())}/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(d.userid))}">Unsubscribe</a> in one click, or change this any time in your account settings.` : 'You can turn this off any time in your account settings.'}</p>
</div>`,
  };
};

/** Returns true only when the email was actually delivered (so a missing SMTP config doesn't burn the one reminder). */
export const sendCartReminder = async (d: CartReminderData): Promise<boolean> => {
  const { subject, html } = renderCartReminder(d);
  const t = getTransport();
  if (!t) { await logEmail(d.email, 'cart_reminder', subject, 'skipped'); return false; }
  try {
    await t.sendMail({ from: `"${storeName()}" <${process.env.SMTP_USER}>`, to: d.email, subject, html });
    await logEmail(d.email, 'cart_reminder', subject, 'sent');
    return true;
  } catch (err) {
    await logEmail(d.email, 'cart_reminder', subject, 'failed', (err as Error).message);
    return false;
  }
};

// ------------------------------------------------------ account emails

export const accountMail = async (template: string, to: string, subject: string, html: string): Promise<boolean> => {
  const t = getTransport();
  if (!t) { await logEmail(to, template, subject, 'skipped'); return false; }
  try {
    await t.sendMail({ from: `"${storeName()}" <${process.env.SMTP_USER}>`, to, subject, html });
    await logEmail(to, template, subject, 'sent');
    return true;
  } catch (err) {
    await logEmail(to, template, subject, 'failed', (err as Error).message);
    return false;
  }
};

/**
 * One marketing email. Unlike accountMail it is not queued for retry: a campaign is
 * resumed from its own recipient rows, so a retry here would send it twice.
 */
export const campaignMail = async (campaignid: number, to: string, mail: { subject: string; html: string }): Promise<boolean> => {
  const t = getTransport();
  if (!t) { await logEmail(to, `campaign:${campaignid}`, mail.subject, 'skipped'); return false; }
  try {
    await t.sendMail({ from: `"${storeName()}" <${process.env.SMTP_USER}>`, to, subject: mail.subject, html: mail.html });
    await logEmail(to, `campaign:${campaignid}`, mail.subject, 'sent');
    return true;
  } catch (err) {
    await logEmail(to, `campaign:${campaignid}`, mail.subject, 'failed', (err as Error).message);
    return false;
  }
};


export const renderVerification = (username: string, token: string) => {
  const link = `${siteUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Confirm your email address',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">Welcome, ${esc(username)}!</h2>
  <p>Please confirm your email address so you can place orders. The link works for 24 hours.</p>
  <p style="margin:24px 0"><a href="${esc(link)}" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Confirm my email</a></p>
  <p style="color:#666;font-size:13px">Or paste this into your browser:<br>${esc(link)}</p>
  <p style="color:#999;font-size:12px;margin-top:30px">If you didn't create an account, you can ignore this email.</p>
</div>`,
  };
};

export const sendVerificationEmail = (to: string, username: string, token: string): Promise<boolean> => {
  const { subject, html } = renderVerification(username, token);
  return accountMail('email_verification', to, subject, html);
};

/** Sent to the owner when someone tries to sign up with their email or phone: the only place that fact is ever revealed. */
export const sendSignupAttempt = (to: string, username: string): Promise<boolean> =>
  accountMail('signup_attempt', to, `Someone tried to sign up with your ${storeName()} details`,
    `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333"><h2>You already have an account</h2><p>Hi ${esc(username)}, someone (hopefully you) just tried to create a ${esc(storeName())} account using your email address or phone number. Because you already have one, nothing was created.</p><p>You can sign in, or reset your password from the sign-in page if you have forgotten it. If this wasn't you, you can ignore this email.</p></div>`);

export const sendAccountDeleted = (to: string, username: string): Promise<boolean> =>
  accountMail('account_deleted', to, 'Your account has been deleted',
    `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333"><h2>Account deleted</h2><p>Hi ${esc(username)}, your account and personal data have been removed. Order records are kept in anonymised form for accounting, as the law requires.</p></div>`);

export const sendOtpEmail = (to: string, username: string, code: string): Promise<boolean> =>
  accountMail('password_otp', to, 'Your verification code', `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">
  <h2 style="color:#111">Your verification code</h2>
  <p>Hi ${esc(username)}, use this code to reset your ${esc(storeName())} password. It is valid for <strong>5 minutes</strong>.</p>
  <p style="font-size:34px;font-weight:700;letter-spacing:10px;color:#111;margin:24px 0">${esc(code)}</p>
  <p style="color:#999;font-size:12px">If you didn't ask for this, you can ignore this email: your password hasn't changed. Never share this code with anyone.</p>
</div>`);

/** Forwards a contact-form message to the support inbox (reply-to is the customer). */
export const sendContactToSupport = async (m: { id: number; name: string; email: string; phone: string; method: string; message: string }): Promise<'sent' | 'failed' | 'skipped'> => {
  const to = supportEmail();
  const t = getTransport();
  const subject = `Contact form #${m.id} from ${m.name}`;
  if (!t || !to) { await logEmail(to ?? 'unconfigured', 'contact', subject, 'skipped'); return 'skipped'; }
  try {
    await t.sendMail({
      from: `"${storeName()}" <${process.env.SMTP_USER}>`, to, replyTo: m.email, subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;color:#333"><h2>New message #${m.id}</h2>
        <p><strong>${esc(m.name)}</strong> &lt;${esc(m.email)}&gt; &middot; ${esc(m.phone)} &middot; prefers ${esc(m.method)}</p>
        <p style="white-space:pre-wrap;border-left:3px solid #ddd;padding-left:12px">${esc(m.message)}</p></div>`,
    });
    await logEmail(to, 'contact', subject, 'sent');
    return 'sent';
  } catch (err) {
    await logEmail(to, 'contact', subject, 'failed', (err as Error).message);
    return 'failed';
  }
};


// ---------------------------------------------------------- marketplace sellers

/** A short, plain message to a seller. `body` is trusted HTML built from escaped parts. */
export const sendSellerMail = (template: string, to: string, subject: string, body: string): Promise<boolean> =>
  accountMail(template, to, subject, `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#333">${body}</div>`);

/** "You have a new message" mail for a customer or seller conversation. The text is escaped; `path` is where to read and answer it. */
export const sendConversationMail = (to: string, from: string, subject: string, text: string, path: string): Promise<boolean> =>
  sendSellerMail('conversation_message', to, `New message: ${subject}`.slice(0, 200),
    `<p><strong>${esc(from)}</strong> wrote about <em>${esc(subject)}</em>:</p><blockquote style="margin:12px 0;padding:8px 14px;border-left:3px solid #ccc;white-space:pre-line">${esc(text.slice(0, 1000))}</blockquote><p><a href="${esc(sellerLink(path))}">Read and reply</a></p>`);

export const sellerLink = (path: string) => `${siteUrl()}${path}`;

/** Tells each seller which of their items were just ordered and where to find them. */
export const notifySellersOfOrder = async (orderid: number): Promise<void> => {
  const { rows } = await client.query(
    `SELECT s.seller_id, s.company_name, COALESCE(s.email, u.email) AS email, p.title, oi.quantity, oi.unit_price, oi.seller_earning
     FROM orderitems oi JOIN sellers s ON s.seller_id = oi.seller_id JOIN users u ON u.userid = s.userid JOIN products p ON p.productid = oi.productid
     WHERE oi.orderid = $1 ORDER BY oi.orderitemid`, [orderid]);
  const bySeller = new Map<number, typeof rows>();
  for (const r of rows) bySeller.set(r.seller_id, [...(bySeller.get(r.seller_id) ?? []), r]);
  for (const [, items] of bySeller) {
    const first = items[0];
    if (!first.email) continue;
    const earn = items.reduce((n, i) => n + Number(i.seller_earning), 0);
    await sendSellerMail('seller_new_order', first.email, `New order #${orderid} to fulfil`,
      `<h2 style="color:#111">You have a new order</h2><p>Hi ${esc(first.company_name)}, order <strong>#${orderid}</strong> includes:</p>
       <ul>${items.map(i => `<li>${esc(i.title)} &times; ${i.quantity}</li>`).join('')}</ul>
       <p>Your earnings from this order: <strong>${money(earn)}</strong>.</p>
       <p><a href="${esc(sellerLink(`/seller/orders/${orderid}`))}" style="background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Open the order</a></p>`);
  }
};

/**
 * Warns a seller when an order has just taken a product of theirs down to the low-stock level (and only then: a product
 * that was already low does not send another mail with every sale).
 */
export const notifyLowStock = async (orderid: number): Promise<void> => {
  const threshold = getConfig().lowStockThreshold;
  const { rows } = await client.query(
    `SELECT s.seller_id, s.company_name, COALESCE(s.email, u.email) AS email, p.productid, p.title, p.stock
     FROM (SELECT productid, SUM(quantity)::int AS qty FROM orderitems WHERE orderid = $1 AND seller_id IS NOT NULL GROUP BY productid) oi
     JOIN products p ON p.productid = oi.productid JOIN sellers s ON s.seller_id = p.seller_id JOIN users u ON u.userid = s.userid
     WHERE p.stock <= $2 AND p.stock + oi.qty > $2 ORDER BY p.productid`, [orderid, threshold]);
  const bySeller = new Map<number, typeof rows>();
  for (const r of rows) bySeller.set(r.seller_id, [...(bySeller.get(r.seller_id) ?? []), r]);
  for (const [, items] of bySeller) {
    if (!items[0].email) continue;
    await sendSellerMail('seller_low_stock', items[0].email, items.length === 1 ? `Low stock: ${items[0].title}` : `Low stock on ${items.length} products`,
      `<h2 style="color:#111">Running low</h2><p>Hi ${esc(items[0].company_name)}, these products are nearly sold out:</p>
       <ul>${items.map(i => `<li>${esc(i.title)}: ${i.stock === 0 ? '<strong>sold out</strong>' : `${i.stock} left`}</li>`).join('')}</ul>
       <p><a href="${esc(sellerLink('/seller/products?lowStock=true'))}">Restock your products</a></p>`);
  }
};
