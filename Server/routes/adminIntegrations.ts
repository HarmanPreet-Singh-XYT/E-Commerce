import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { ALL_SCOPES, createApiKey } from '../lib/apiKeys';
import { createEndpoint, dispatchDue, enqueueForEndpoint, isDeliverableUrl, WEBHOOK_EVENTS } from '../lib/webhooks';

/** API keys and webhook endpoints. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => {
  const e = err as Error & { code?: string };
  if (e?.code === 'INVALID_URL') return res.status(400).json({ error: 'Enter a valid http(s) URL.' });
  if (e?.code === 'INVALID_SCOPE') return res.status(400).json({ error: 'Choose at least one scope.' });
  const { status, body } = toHttp(err);
  res.status(status).json(body);
};
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

// ------------------------------------------------------------------ API keys

router.get('/api-keys', async (_req: Request, res: Response) => {
  try {
    // Never select key_hash: the plaintext is gone and the hash is not useful to show.
    const keys = (await client.query(
      `SELECT keyid, name, key_prefix, scopes, active, last_used_at, expires_at, createdat
       FROM api_keys ORDER BY createdat DESC`)).rows;
    res.json({ keys, availableScopes: ALL_SCOPES });
  } catch (err) { fail(res, err); }
});

router.post('/api-keys', checkSchema({
  name: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 80 } } },
  scopes: { in: ['body'], isArray: { options: { min: 1 } } },
  expiresAt: { in: ['body'], optional: { options: { values: 'falsy' } }, isISO8601: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Give the key a name and at least one scope.' });
  const d = matchedData(req);
  try {
    const created = await createApiKey(client, {
      name: d.name as string,
      scopes: (d.scopes as string[]).map(String),
      expiresAt: (d.expiresAt as string) ?? null,
      createdBy: req.adminId ?? null,
    });
    // The only time the key is ever shown.
    res.status(201).json({ keyid: created.keyid, key: created.key, prefix: created.prefix });
  } catch (err) { fail(res, err); }
});

router.patch('/api-keys/:id', checkSchema({
  id,
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  name: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 80 } } },
  scopes: { in: ['body'], optional: true, isArray: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE api_keys SET active = COALESCE($2, active), name = COALESCE($3, name),
              scopes = COALESCE($4, scopes) WHERE keyid = $1
       RETURNING keyid, name, key_prefix, scopes, active, last_used_at, expires_at, createdat`,
      [d.id, d.active ?? null, d.name ?? null, Array.isArray(d.scopes) ? (d.scopes as string[]).join(' ') : null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Key not found' });
    res.json({ key: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.delete('/api-keys/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM api_keys WHERE keyid = $1 RETURNING keyid`, [matchedData(req).id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Key not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ------------------------------------------------------- webhook endpoints

router.get('/webhook-endpoints', async (_req: Request, res: Response) => {
  try {
    const endpoints = (await client.query(
      `SELECT e.endpointid, e.url, e.description, e.events, e.secret_hint, e.active, e.created_at,
              (SELECT count(*)::int FROM webhook_deliveries d WHERE d.endpointid = e.endpointid AND d.status = 'pending') AS pending,
              (SELECT count(*)::int FROM webhook_deliveries d WHERE d.endpointid = e.endpointid AND d.status = 'abandoned') AS abandoned,
              (SELECT max(d.delivered_at) FROM webhook_deliveries d WHERE d.endpointid = e.endpointid AND d.status = 'delivered') AS last_delivered
       FROM webhook_endpoints e ORDER BY e.created_at DESC`)).rows;
    const recent = (await client.query(
      `SELECT d.deliveryid, d.endpointid, d.event, d.status, d.attempts, d.last_error, d.response_code, d.created_at, d.delivered_at
       FROM webhook_deliveries d ORDER BY d.created_at DESC LIMIT 50`)).rows;
    res.json({ endpoints, recent, availableEvents: WEBHOOK_EVENTS });
  } catch (err) { fail(res, err); }
});

router.post('/webhook-endpoints', checkSchema({
  url: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 8, max: 500 } } },
  description: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 120 } } },
  events: { in: ['body'], optional: true, isArray: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Enter a URL.' });
  const d = matchedData(req);
  if (!isDeliverableUrl(d.url as string)) return res.status(400).json({ error: 'Enter a valid http(s) URL.' });
  try {
    const created = await createEndpoint(client, {
      url: d.url as string, description: (d.description as string) ?? null,
      events: Array.isArray(d.events) ? (d.events as string[]).map(String) : undefined,
    });
    // The signing secret is shown once; the receiver needs it to verify signatures.
    res.status(201).json({ endpointid: created.endpointid, secret: created.secret });
  } catch (err) { fail(res, err); }
});

router.patch('/webhook-endpoints/:id', checkSchema({
  id,
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  events: { in: ['body'], optional: true, isArray: true },
  url: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  if (d.url !== undefined && !isDeliverableUrl(d.url as string)) return res.status(400).json({ error: 'Enter a valid http(s) URL.' });
  try {
    const r = await client.query(
      `UPDATE webhook_endpoints SET active = COALESCE($2, active), events = COALESCE($3, events), url = COALESCE($4, url)
       WHERE endpointid = $1 RETURNING endpointid`, [d.id, d.active ?? null, Array.isArray(d.events) ? (d.events as string[]).join(',') : null, d.url ?? null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Endpoint not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.delete('/webhook-endpoints/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(`DELETE FROM webhook_endpoints WHERE endpointid = $1 RETURNING endpointid`, [matchedData(req).id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Endpoint not found' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

/** Sends an endpoint a sample event, so an integration can be tested before going live. */
router.post('/webhook-endpoints/:id/test', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const endpointid = matchedData(req).id as number;
  try {
    const ep = (await client.query(`SELECT endpointid, events FROM webhook_endpoints WHERE endpointid = $1`, [endpointid])).rows[0];
    if (!ep) return res.status(404).json({ error: 'Endpoint not found' });
    const subscribed = ep.events === '*' ? [] : String(ep.events).split(',').map(e => e.trim()).filter(Boolean);
    const event = (subscribed[0] ?? 'order.created') as never;
    // Only this endpoint receives the test, not every endpoint that happens to want the same event.
    await enqueueForEndpoint(client, endpointid, event, { test: true, message: 'This is a test event from your store.' });
    // Send immediately rather than waiting for housekeeping.
    const result = await dispatchDue(10);
    res.json({ queued: true, ...result });
  } catch (err) { fail(res, err); }
});

/** Delivers anything due now, instead of waiting for the next housekeeping run. */
router.post('/webhook-deliveries/dispatch', async (_req: Request, res: Response) => {
  try { res.json(await dispatchDue(50)); } catch (err) { fail(res, err); }
});

export default router;
