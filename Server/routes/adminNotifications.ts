import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';

/** Notification matrix and the staff in-app notices. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

const EVENTS = ['order_confirmation', 'payment_failed', 'order_shipped', 'order_delivered', 'order_cancelled', 'refund_issued', 'return_update', 'items_cancelled', 'staff_notice'];
const CHANNELS = ['email', 'sms', 'in_app'];

router.get('/notifications', async (_req: Request, res: Response) => {
  try {
    const [rows, notices] = await Promise.all([
      client.query(`SELECT event, channel, enabled FROM notification_settings`),
      client.query(`SELECT notificationid, title, body, link, read_at, createdat FROM in_app_notifications ORDER BY notificationid DESC LIMIT 50`),
    ]);
    const map = new Map(rows.rows.map(r => [`${r.event}:${r.channel}`, r.enabled !== false]));
    const settings = EVENTS.flatMap(event => CHANNELS.map(channel => ({ event, channel, enabled: map.get(`${event}:${channel}`) ?? true })));
    res.json({ settings, notices: notices.rows, smsConfigured: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM) });
  } catch (err) { fail(res, err); }
});

router.put('/notifications', checkSchema({
  event: { in: ['body'], isIn: { options: [EVENTS] } },
  channel: { in: ['body'], isIn: { options: [CHANNELS] } },
  enabled: { in: ['body'], isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid notification setting' });
  const d = matchedData(req);
  try {
    await client.query(
      `INSERT INTO notification_settings (event, channel, enabled) VALUES ($1,$2,$3)
       ON CONFLICT (event, channel) DO UPDATE SET enabled = EXCLUDED.enabled`, [d.event, d.channel, d.enabled]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/notifications/read', checkSchema({ notificationid: { in: ['body'], optional: true, isInt: { options: { min: 1 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const notificationid = matchedData(req).notificationid as number | undefined;
  try {
    if (notificationid) await client.query(`UPDATE in_app_notifications SET read_at = COALESCE(read_at, now()) WHERE notificationid = $1`, [notificationid]);
    else await client.query(`UPDATE in_app_notifications SET read_at = COALESCE(read_at, now()) WHERE read_at IS NULL`);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
