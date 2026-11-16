import { randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';
import { hashSecret, signPayload } from './apiKeys';

type Db = Pool | PoolClient;

/**
 * Outbound webhooks.
 *
 * `enqueue` writes a delivery row and returns immediately: an event fired inside an order
 * transaction must never wait on someone else's HTTP endpoint, and must survive a crash.
 * `dispatchDue` is what actually makes the HTTP call, from housekeeping and from the admin
 * "send now" action. Delivery is at-least-once, so each request carries an id the receiver
 * can use to de-duplicate.
 */

export type WebhookEvent =
  | 'order.created' | 'order.paid' | 'order.fulfilled' | 'order.cancelled' | 'order.refunded'
  | 'order.return_requested' | 'order.edited'
  | 'product.created' | 'product.updated' | 'product.deleted'
  | 'inventory.updated'
  | 'customer.created';

export const WEBHOOK_EVENTS: WebhookEvent[] = [
  'order.created', 'order.paid', 'order.fulfilled', 'order.cancelled', 'order.refunded',
  'order.return_requested', 'order.edited',
  'product.created', 'product.updated', 'product.deleted',
  'inventory.updated',
  'customer.created',
];

export interface Endpoint {
  endpointid: number;
  url: string;
  events: string;
}

const endpointWants = (events: string, event: WebhookEvent): boolean => {
  const list = events.split(',').map(e => e.trim()).filter(Boolean);
  return list.includes('*') || list.includes(event);
};

/** Refuses anything that isn't a plain http(s) URL, so a webhook can't be pointed at a local file or socket. */
export const isDeliverableUrl = (raw: string): boolean => {
  try {
    const u = new URL(raw);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
};

export const createEndpoint = async (db: Db, p: { url: string; description?: string | null; events?: string[] }): Promise<{ endpointid: number; secret: string }> => {
  if (!isDeliverableUrl(p.url)) throw Object.assign(new Error('INVALID_URL'), { code: 'INVALID_URL' });
  const secret = `whsec_${randomBytes(24).toString('base64url')}`;
  const events = p.events?.length ? p.events.join(',') : '*';
  const row = (await db.query(
    `INSERT INTO webhook_endpoints (url, description, events, secret_hash, secret_hint)
     VALUES ($1,$2,$3,$4,$5) RETURNING endpointid`,
    [p.url, p.description ?? null, events, hashSecret(secret), secret.slice(0, 12)])).rows[0];
  return { endpointid: row.endpointid, secret };
};

/**
 * Queues an event for every endpoint that wants it. Safe to call inside a transaction:
 * the rows commit with the order, and nothing leaves the building until dispatch runs.
 */
export const enqueue = async (db: Db, event: WebhookEvent, data: Record<string, unknown>): Promise<number> => {
  const endpoints = (await db.query(`SELECT endpointid, events FROM webhook_endpoints WHERE active`)).rows as Endpoint[];
  const targets = endpoints.filter(e => endpointWants(e.events, event));
  if (targets.length === 0) return 0;
  const payload = JSON.stringify({
    id: `evt_${randomBytes(12).toString('hex')}`,
    event,
    created: new Date().toISOString(),
    data,
  });
  for (const t of targets) {
    await db.query(
      `INSERT INTO webhook_deliveries (endpointid, event, payload) VALUES ($1,$2,$3)`,
      [t.endpointid, event, payload]);
  }
  return targets.length;
};

/** Fire-and-forget: a failure here must never break the action that caused it. */
export const emit = (event: WebhookEvent, data: Record<string, unknown>): void => {
  void enqueue(client, event, data).catch(err => console.error(`[webhooks]: could not queue ${event}:`, (err as Error).message));
};

const MAX_ATTEMPTS = 8;
const TIMEOUT_MS = 10_000;

const one = async (delivery: any): Promise<'delivered' | 'failed' | 'abandoned'> => {
  const endpoint = (await client.query(
    `SELECT url, secret_hash, active FROM webhook_endpoints WHERE endpointid = $1`, [delivery.endpointid])).rows[0];
  if (!endpoint || !endpoint.active) {
    await client.query(`UPDATE webhook_deliveries SET status = 'abandoned', last_error = 'The endpoint was removed or switched off' WHERE deliveryid = $1`, [delivery.deliveryid]);
    return 'abandoned';
  }
  const body = typeof delivery.payload === 'string' ? delivery.payload : JSON.stringify(delivery.payload);
  // The receiver cannot see our secret, so the signature is sent alongside the raw body.
  // A receiver that stores the secret can recompute it and reject anything forged.
  const signature = signPayload(endpoint.secret_hash, body);
  const eventId = (() => { try { return JSON.parse(body).id as string; } catch { return ''; } })();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Store-Webhooks/1',
        // Same shape as Stripe's, because every integration already knows how to check it.
        'X-Webhook-Signature': `sha256=${signature}`,
        'X-Webhook-Id': eventId,
        'X-Webhook-Event': delivery.event,
        'X-Webhook-Attempt': String((delivery.attempts ?? 0) + 1),
      },
      body,
      signal: controller.signal,
    });
    if (res.ok) {
      await client.query(
        `UPDATE webhook_deliveries SET status = 'delivered', attempts = attempts + 1, response_code = $2,
                delivered_at = now(), last_error = NULL WHERE deliveryid = $1`,
        [delivery.deliveryid, res.status]);
      return 'delivered';
    }
    return await fail(delivery, `Endpoint returned ${res.status}`, res.status);
  } catch (err) {
    return await fail(delivery, (err as Error).message, null);
  } finally {
    clearTimeout(timer);
  }
};

const fail = async (delivery: any, message: string, code: number | null): Promise<'failed' | 'abandoned'> => {
  const attempts = (delivery.attempts ?? 0) + 1;
  // Backs off 1 min, 2, 4, 8, ... after the first few tries, then gives up.
  const giveUp = attempts >= MAX_ATTEMPTS;
  await client.query(
    `UPDATE webhook_deliveries SET status = $2::varchar, attempts = $3, last_error = $4, response_code = $5,
            next_retry_at = CASE WHEN $2::varchar = 'pending' THEN now() + make_interval(mins => $6::int) ELSE next_retry_at END
     WHERE deliveryid = $1`,
    [delivery.deliveryid, giveUp ? 'abandoned' : 'pending', attempts, message.slice(0, 500), code,
      Math.min(60, 2 ** Math.min(attempts, 6))]);
  return giveUp ? 'abandoned' : 'failed';
};

/** Sends everything that is due. Returns how many were attempted and delivered. */
export const dispatchDue = async (limit = 20): Promise<{ attempted: number; delivered: number }> => {
  const due = (await client.query(
    `SELECT deliveryid, endpointid, event, payload, attempts FROM webhook_deliveries
     WHERE status = 'pending' AND next_retry_at <= now() ORDER BY next_retry_at LIMIT $1`, [limit])).rows;
  let delivered = 0;
  for (const d of due) {
    if ((await one(d)) === 'delivered') delivered++;
  }
  return { attempted: due.length, delivered };
};
