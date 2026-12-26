import express, { Request, Response } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { client } from '../data/DB';
import { keyedLimiter } from '../middleware/rateLimit';

/** Inbound messages from social channels. Tokens stay in the server environment. */
const router = express.Router();
const limiter = keyedLimiter(300, 60 * 60, () => 'channels', 'Too many messages.');

const save = async (channel: string, externalId: string | undefined, sender: string | undefined, name: string | undefined, body: string | undefined) => {
  if (typeof body !== 'string' || !body.trim()) return;
  await client.query(
    `INSERT INTO channel_messages (channel, external_id, sender, sender_name, body) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (channel, external_id) WHERE external_id IS NOT NULL DO NOTHING`, [channel, externalId ?? null, sender ?? null, name ?? null, body.slice(0, 4000)]);
};

const secretMatches = (given: unknown, expected: string | undefined): boolean => {
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

// Telegram: set the webhook to /api/channels/telegram/<TELEGRAM_WEBHOOK_SECRET>.
router.post('/telegram/:secret', limiter, async (req: Request, res: Response) => {
  if (!secretMatches(req.params.secret, process.env.TELEGRAM_WEBHOOK_SECRET)) return res.status(404).end();
  try {
    const m = req.body?.message ?? req.body?.edited_message;
    if (m) await save('telegram', m.message_id ? String(m.message_id) : undefined, m.chat?.id ? String(m.chat.id) : undefined, [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username, m.text);
    res.json({ ok: true });
  } catch (err) { console.error('telegram webhook', err); res.json({ ok: true }); }
});

// Meta (Messenger / Instagram / WhatsApp Cloud API) verification handshake.
router.get('/meta/webhook', (req: Request, res: Response) => {
  if (process.env.META_VERIFY_TOKEN && req.query['hub.mode'] === 'subscribe' && secretMatches(req.query['hub.verify_token'], process.env.META_VERIFY_TOKEN)) {
    return res.send(String(req.query['hub.challenge'] ?? ''));
  }
  res.status(403).end();
});

const metaSignatureOk = (req: Request): boolean => {
  const secret = process.env.META_APP_SECRET;
  // Fail closed: an unconfigured app secret must never make the webhook publicly writable.
  if (!secret) return false;
  const raw = (req as Request & { rawBody?: Buffer }).rawBody;
  const given = String(req.headers['x-hub-signature-256'] ?? '');
  if (!raw || !given) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
  return secretMatches(given, expected);
};

const handleMeta = async (req: Request, res: Response) => {
  try {
    for (const entry of req.body?.entry ?? []) {
      const platform = entry.messaging ? 'messenger' : entry.changes ? 'instagram' : 'whatsapp';
      for (const event of [...(entry.messaging ?? []), ...(entry.changes ?? [])]) {
        const value = event.value ?? event;
        const msg = value.message ?? value.messages?.[0];
        if (!msg) continue;
        await save(platform, msg.mid ?? msg.id, event.sender?.id ?? msg.from, value.sender?.name ?? value.contacts?.[0]?.profile?.name, msg.text?.body ?? msg.text);
      }
    }
  } catch (err) { console.error('meta webhook', err); }
  res.json({ ok: true });
};

// Meta can call a secret URL: /api/channels/meta/<META_WEBHOOK_SECRET>/webhook.
router.post('/meta/:secret/webhook', limiter, (req: Request, res: Response, next) => {
  if (!secretMatches(req.params.secret, process.env.META_WEBHOOK_SECRET)) return res.status(404).end();
  if (!metaSignatureOk(req)) return res.status(403).end();
  next();
}, handleMeta);

// The unsecreted path is refused once a secret is configured.
router.post('/meta/webhook', limiter, (req: Request, res: Response, next) => {
  if (process.env.META_WEBHOOK_SECRET) return res.status(404).end();
  if (!metaSignatureOk(req)) return res.status(403).end();
  next();
}, handleMeta);

export default router;
