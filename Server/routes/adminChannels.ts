import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';

/** Unified inbound social inbox. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

router.get('/channels', checkSchema({
  channel: { in: ['query'], optional: true, isIn: { options: [['whatsapp', 'messenger', 'instagram', 'telegram']] } },
  handled: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid filter' });
  const d = matchedData(req);
  const where: string[] = [];
  const args: unknown[] = [];
  if (d.channel) { args.push(d.channel); where.push(`channel = $${args.length}`); }
  if (d.handled !== undefined) { args.push(d.handled); where.push(`handled = $${args.length}`); }
  try {
    const messages = (await client.query(
      `SELECT * FROM channel_messages ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY messageid DESC LIMIT 200`, args)).rows;
    res.json({
      messages,
      configured: {
        telegram: !!process.env.TELEGRAM_WEBHOOK_SECRET,
        telegramReply: !!process.env.TELEGRAM_BOT_TOKEN,
        meta: !!(process.env.META_VERIFY_TOKEN || process.env.META_WEBHOOK_SECRET),
        metaReply: !!process.env.META_PAGE_TOKEN,
      },
    });
  } catch (err) { fail(res, err); }
});

router.post('/channels/:id/reply', checkSchema({
  id: { in: ['params'], isInt: { options: { min: 1 } }, toInt: true },
  body: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 2000 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Write a reply first' });
  const d = matchedData(req);
  try {
    const msg = (await client.query(`SELECT * FROM channel_messages WHERE messageid = $1`, [d.id])).rows[0];
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    if (!msg.sender) return res.status(400).json({ error: 'This message has no sender to reply to.' });
    let externalId: string | undefined;
    if (msg.channel === 'telegram') {
      if (!process.env.TELEGRAM_BOT_TOKEN) return res.status(503).json({ error: 'Add TELEGRAM_BOT_TOKEN to send replies.', code: 'CHANNEL_NOT_CONFIGURED' });
      const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: msg.sender, text: d.body }),
      });
      const data: any = await r.json().catch(() => ({}));
      if (!r.ok || data.ok === false) return res.status(502).json({ error: 'Telegram refused the reply.' });
      externalId = data.result?.message_id ? String(data.result.message_id) : undefined;
    } else {
      if (!process.env.META_PAGE_TOKEN) return res.status(503).json({ error: 'Add META_PAGE_TOKEN to send replies.', code: 'CHANNEL_NOT_CONFIGURED' });
      const url = msg.channel === 'whatsapp'
        ? `https://graph.facebook.com/v20.0/${process.env.META_PHONE_NUMBER_ID}/messages`
        : 'https://graph.facebook.com/v20.0/me/messages';
      const payload = msg.channel === 'whatsapp'
        ? { messaging_product: 'whatsapp', to: msg.sender, type: 'text', text: { body: d.body } }
        : { recipient: { id: msg.sender }, message: { text: d.body } };
      const r = await fetch(url, {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.META_PAGE_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data: any = await r.json().catch(() => ({}));
      if (!r.ok || data.error) return res.status(502).json({ error: 'Meta refused the reply.' });
      externalId = data.message_id ? String(data.message_id) : undefined;
    }
    const out = await client.query(
      `INSERT INTO channel_messages (channel, external_id, sender, sender_name, body, handled, direction)
       VALUES ($1,$2,$3,'Store',$4,true,'out') RETURNING *`,
      [msg.channel, externalId ?? null, msg.sender, d.body]);
    res.status(201).json({ message: out.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/channels/:id', checkSchema({
  id: { in: ['params'], isInt: { options: { min: 1 } }, toInt: true },
  handled: { in: ['body'], isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid update' });
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE channel_messages SET handled = $2 WHERE messageid = $1 RETURNING *`, [d.id, d.handled]);
    if (!r.rowCount) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: r.rows[0] });
  } catch (err) { fail(res, err); }
});

export default router;
