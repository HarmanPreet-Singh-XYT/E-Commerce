import { client } from '../data/DB';

/** A missing row means the channel is on, so new events keep working without seeding. */
export const notificationEnabled = async (event: string, channel: 'email' | 'sms' | 'in_app'): Promise<boolean> => {
  const r = (await client.query(`SELECT enabled FROM notification_settings WHERE event = $1 AND channel = $2`, [event, channel])).rows[0];
  return r ? r.enabled !== false : true;
};

/** Small in-app notice for every admin; harmless if there are none. */
export const notifyAdmins = async (n: { title: string; body?: string; link?: string }): Promise<void> => {
  if (!(await notificationEnabled('staff_notice', 'in_app'))) return;
  await client.query(
    `INSERT INTO in_app_notifications (userid, title, body, link)
     SELECT userid, $1, $2, $3 FROM users WHERE role = 'admin'`, [n.title.slice(0, 160), n.body?.slice(0, 500) ?? null, n.link?.slice(0, 255) ?? null]);
};

const smsConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);

/** Twilio adapter. Without credentials this is a no-op, so the rest of the app never depends on it. */
export const sendSms = async (to: string, body: string): Promise<boolean> => {
  if (!smsConfigured()) return false;
  try {
    const sid = process.env.TWILIO_ACCOUNT_SID as string;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM as string, Body: body.slice(0, 320) }),
    });
    if (!r.ok) console.error('Twilio SMS failed', r.status, await r.text().catch(() => ''));
    return r.ok;
  } catch (err) { console.error('Twilio SMS error', (err as Error).message); return false; }
};

/** One short SMS per order event, when the store enabled SMS for it and Twilio is configured. */
export const sendOrderSms = async (orderid: number, event: string): Promise<void> => {
  if (!(await notificationEnabled(event, 'sms'))) return;
  const row = (await client.query(
    `SELECT u.mobile_number, o.totalamount FROM orders o JOIN users u ON u.userid = o.userid WHERE o.orderid = $1`, [orderid])).rows[0];
  if (!row?.mobile_number) return;
  const text: Record<string, string> = {
    order_confirmation: `Your order #${orderid} has been received.`,
    order_shipped: `Your order #${orderid} has shipped.`,
    order_delivered: `Your order #${orderid} has been delivered.`,
    order_cancelled: `Your order #${orderid} has been cancelled.`,
    refund_issued: `A refund was issued for order #${orderid}.`,
  };
  if (text[event]) await sendSms(String(row.mobile_number), text[event]);
};
