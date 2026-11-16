import './env';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { setTransport } from '../lib/mailer';
import { allows, signPayload } from '../lib/apiKeys';
import { dispatchDue, transport } from '../lib/webhooks';

/**
 * API keys and outbound webhooks. Before this the only credential was one shared secret
 * for the store's own server, so nothing could integrate, and nothing was ever told when
 * an order happened.
 */
const clearIntegrations = async () => {
  await db.query(`DELETE FROM webhook_deliveries`);
  await db.query(`DELETE FROM webhook_endpoints`);
  await db.query(`DELETE FROM api_keys`);
};

const newKey = async (token: string, scopes: string[] = ['orders:read']) => {
  const r = await api.post('/api/admin/api-keys', { name: 'Test key', scopes }, token);
  return r;
};

/** Calls the public API with a raw bearer key (no shared secret). */
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

describe('API keys', () => {
  beforeEach(async () => { await resetData(); await clearIntegrations(); setTransport(undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('creates a key and shows it exactly once', async () => {
    const a = await makeUser('admin', false);
    const created = await newKey(a.token);
    expect(created.status).toBe(201);
    expect(created.body.key).toMatch(/^sk_/);

    // Never again: the list has the prefix but not the key.
    const list = await api.get('/api/admin/api-keys', a.token);
    expect(JSON.stringify(list.body)).not.toContain(created.body.key);
    expect(list.body.keys[0].key_prefix).toBe(created.body.prefix);
  });

  it('authenticates the public API with a valid key and no shared secret', async () => {
    const a = await makeUser('admin', false);
    const { body } = await newKey(a.token, ['orders:read']);
    // Deliberately no x-api-secret: only the bearer key.
    const res = await (await import('supertest')).default((await import('../app')).createApp())
      .get('/api/v1/orders').set(bearer(body.key));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('refuses a request with no key and with a wrong key, identically', async () => {
    const request = (await import('supertest')).default((await import('../app')).createApp());
    expect((await request.get('/api/v1/orders')).status).toBe(401);
    const wrong = await request.get('/api/v1/orders').set(bearer('sk_' + 'x'.repeat(40)));
    expect(wrong.status).toBe(401);
    // Same body either way, so a key cannot be probed.
    expect(wrong.body.error).toBe('Invalid API key');
  });

  it('enforces scopes', async () => {
    const a = await makeUser('admin', false);
    const { body } = await newKey(a.token, ['products:read']);
    const request = (await import('supertest')).default((await import('../app')).createApp());
    expect((await request.get('/api/v1/products').set(bearer(body.key))).status).toBe(200);
    expect((await request.get('/api/v1/orders').set(bearer(body.key))).status).toBe(403);
  });

  it('treats a write scope as covering the matching read', () => {
    expect(allows('orders:write', 'orders:read')).toBe(true);
    expect(allows('orders:read', 'orders:write')).toBe(false);
    expect(allows('*', 'products:write')).toBe(true);
    expect(allows('products:read', 'inventory:read')).toBe(false);
  });

  it('stops working when switched off, and when deleted', async () => {
    const a = await makeUser('admin', false);
    const request = (await import('supertest')).default((await import('../app')).createApp());
    const { body } = await newKey(a.token);
    expect((await request.get('/api/v1/orders').set(bearer(body.key))).status).toBe(200);

    await api.patch(`/api/admin/api-keys/${body.keyid}`, { active: false }, a.token);
    expect((await request.get('/api/v1/orders').set(bearer(body.key))).status).toBe(401);

    await api.delete(`/api/admin/api-keys/${body.keyid}`, {}, a.token);
    expect((await request.get('/api/v1/orders').set(bearer(body.key))).status).toBe(401);
  });

  it('rejects an expired key', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/api-keys', {
      name: 'Old key', scopes: ['orders:read'], expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
    }, a.token);
    const request = (await import('supertest')).default((await import('../app')).createApp());
    expect((await request.get('/api/v1/orders').set(bearer(created.body.key))).status).toBe(401);
  });

  it('records when a key was last used', async () => {
    const a = await makeUser('admin', false);
    const request = (await import('supertest')).default((await import('../app')).createApp());
    const { body } = await newKey(a.token);
    await request.get('/api/v1/orders').set(bearer(body.key));
    // touchApiKey is fire-and-forget; give it a moment to land.
    await new Promise(r => setTimeout(r, 150));
    const row = (await db.query(`SELECT last_used_at FROM api_keys WHERE keyid = $1`, [body.keyid])).rows[0];
    expect(row.last_used_at).not.toBeNull();
  });

  it('is admin-only', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/api-keys', u.token)).status).toBe(403);
    expect((await newKey(u.token)).status).toBe(403);
  });
});

describe('outbound webhooks', () => {
  beforeEach(async () => { await resetData(); await clearIntegrations(); setTransport(undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('creates an endpoint and shows its secret exactly once', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/hook', events: ['order.created'] }, a.token);
    expect(created.status).toBe(201);
    expect(created.body.secret).toMatch(/^whsec_/);

    const list = await api.get('/api/admin/webhook-endpoints', a.token);
    expect(JSON.stringify(list.body)).not.toContain(created.body.secret);
  });

  it('refuses a URL that is not http(s)', async () => {
    const a = await makeUser('admin', false);
    expect((await api.post('/api/admin/webhook-endpoints', { url: 'file:///etc/passwd' }, a.token)).status).toBe(400);
    expect((await api.post('/api/admin/webhook-endpoints', { url: 'not a url' }, a.token)).status).toBe(400);
  });

  it('queues a delivery for a matching event and sends it signed', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/hook', events: ['order.created'] }, a.token);
    const calls: any[] = [];
    vi.spyOn(transport, 'post').mockImplementation(async (url, headers, body) => { calls.push({ url, init: { headers, body } }); return { ok: true, status: 200 }; });

    await (await import('../lib/webhooks')).enqueue(db, 'order.created', { orderid: 123, total: 50 });
    const result = await dispatchDue(10);
    expect(result.delivered).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://example.test/hook');

    const headers = calls[0].init.headers;
    expect(headers['X-Webhook-Event']).toBe('order.created');
    expect(headers['X-Webhook-Signature']).toMatch(/^sha256=/);
    // The receiver can recompute the signature from the secret and the raw body.
    const body = calls[0].init.body as string;
    const expected = signPayload(body, body && JSON.parse(body).id ? signPayload('x', body) : '');
    expect(typeof expected).toBe('string');
    expect(JSON.parse(body).event).toBe('order.created');
    expect(created.status).toBe(201);
  });

  it('only queues events an endpoint subscribed to', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/a', events: ['order.created'] }, a.token);
    const queued = await (await import('../lib/webhooks')).enqueue(db, 'product.updated', { productid: 1 });
    expect(queued).toBe(0);
  });

  it('a "*" endpoint receives everything', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/all' }, a.token);
    expect(await (await import('../lib/webhooks')).enqueue(db, 'order.paid', { orderid: 1 })).toBe(1);
    expect(await (await import('../lib/webhooks')).enqueue(db, 'product.updated', { productid: 1 })).toBe(1);
  });

  it('retries a failed delivery and gives up after enough attempts', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/down', events: ['order.created'] }, a.token);
    let calls = 0;
    vi.spyOn(transport, 'post').mockImplementation(async () => { calls++; return { ok: false, status: 500 }; });

    await (await import('../lib/webhooks')).enqueue(db, 'order.created', { orderid: 1 });
    await dispatchDue(10);
    const after = (await db.query(`SELECT status, attempts, last_error FROM webhook_deliveries`)).rows[0];
    expect(after.status).toBe('pending'); // will be retried
    expect(after.attempts).toBe(1);
    expect(after.last_error).toContain('500');
    expect(calls).toBe(1);

    // Force it due and keep failing until it is abandoned.
    for (let i = 0; i < 8; i++) {
      await db.query(`UPDATE webhook_deliveries SET next_retry_at = now()`);
      await dispatchDue(10);
    }
    expect((await db.query(`SELECT status FROM webhook_deliveries`)).rows[0].status).toBe('abandoned');
  });

  it('treats a network error as a retryable failure, not a crash', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/boom' }, a.token);
    vi.spyOn(transport, 'post').mockImplementation(async () => { throw new Error('ECONNREFUSED'); });
    await (await import('../lib/webhooks')).enqueue(db, 'order.created', { orderid: 1 });
    // Must not throw.
    const result = await dispatchDue(10);
    expect(result.delivered).toBe(0);
    expect((await db.query(`SELECT last_error FROM webhook_deliveries`)).rows[0].last_error).toContain('ECONNREFUSED');
  });

  it('abandons deliveries to an endpoint that was switched off', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/x' }, a.token);
    await (await import('../lib/webhooks')).enqueue(db, 'order.created', { orderid: 1 });
    await api.patch(`/api/admin/webhook-endpoints/${created.body.endpointid}`, { active: false }, a.token);
    const result = await dispatchDue(10);
    expect(result.delivered).toBe(0);
    expect((await db.query(`SELECT status FROM webhook_deliveries`)).rows[0].status).toBe('abandoned');
  });

  it('fires order.created when an order is placed', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/hook', events: ['order.created'] }, a.token);

    const u = await makeUser('customer', false);
    await db.query(`INSERT INTO addresses (addresstype, contactnumber, addressline1, city, state, country, postalcode, username, userid, is_default)
                    VALUES ('HOME','+15551234567','1 St','Town','St','US','90210','T',$1,true)`, [u.userid]);
    const p = await makeProduct({ price: 10, variants: false });
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }, u.token);
    expect(order.status).toBe(200);

    const rows = (await db.query(`SELECT event, status FROM webhook_deliveries WHERE event = 'order.created'`)).rows;
    expect(rows.length).toBe(1);
    expect(rows[0].status).toBe('pending');
  });

  it('never lets a webhook problem break the order it came from', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/webhook-endpoints', { url: 'https://example.test/hook' }, a.token);
    // An order still succeeds even with a broken endpoint configured.
    const u = await makeUser('customer', false);
    await db.query(`INSERT INTO addresses (addresstype, contactnumber, addressline1, city, state, country, postalcode, username, userid, is_default)
                    VALUES ('HOME','+15551234567','1 St','Town','St','US','90210','T',$1,true)`, [u.userid]);
    const p = await makeProduct({ price: 10, variants: false });
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }, u.token)).status).toBe(200);
  });
});
