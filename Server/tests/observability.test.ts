import './env';
import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { client } from '../data/DB';
import { inc, log, metrics, observe, resetMetrics } from '../lib/logger';

const app = createApp();

/**
 * Health, readiness, metrics and structured logging. Before this the only liveness
 * signal was GET /, which sat behind the shared-secret middleware, so an orchestrator
 * could not check the process at all.
 */
describe('health endpoints', () => {
  it('answers liveness without a secret', async () => {
    // No x-api-secret: a load balancer has none.
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('reports readiness with the database checked', async () => {
    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
    expect(res.body.checks.database.ok).toBe(true);
  });

  it('still answers when the database is unreachable, and says not ready', async () => {
    const spy = vi.spyOn(client, 'query').mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not ready');
    expect(res.body.checks.database.ok).toBe(false);
    expect(res.body.checks.database.detail).not.toContain('ECONNREFUSED'); // the cause is logged, not shown
    spy.mockRestore();
  });

  it('refuses metrics without the secret or token, and serves them with the secret', async () => {
    resetMetrics();
    inc('http.requests');
    expect((await request(app).get('/metrics')).status).toBe(401);
    const res = await request(app).get('/metrics').set('x-api-secret', process.env.API_SECRET as string);
    expect(res.status).toBe(200);
    expect(res.body.counters['http.requests']).toBeGreaterThanOrEqual(1);
    expect(res.body.uptime_seconds).toBeGreaterThan(0);
  });

  it('gives every response a request id, and honours one the caller supplied', async () => {
    const a = await request(app).get('/health');
    expect(a.headers['x-request-id']).toMatch(/[0-9a-f-]{36}/);
    const b = await request(app).get('/health').set('x-request-id', 'caller-supplied-id-123');
    expect(b.headers['x-request-id']).toBe('caller-supplied-id-123');
  });

  it('rejects a request id that is not the expected shape, rather than echoing it', async () => {
    const res = await request(app).get('/health').set('x-request-id', '<script>');
    expect(res.headers['x-request-id']).not.toBe('<script>');
  });
});

describe('logger', () => {
  it('never writes secrets to a log line', () => {
    const written: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((s: string) => { written.push(s); });
    log.info('checkout', { password: 'hunter2', cardNumber: '4242424242424242', cvv: '123', apiKey: 'sk_live_x', nested: { token: 'abc' }, orderid: 5 });
    spy.mockRestore();
    const line = written.join('\n');
    expect(line).not.toContain('hunter2');
    expect(line).not.toContain('4242424242424242');
    expect(line).not.toContain('sk_live_x');
    expect(line).not.toContain('abc');
    // The useful field survives.
    expect(line).toContain('"orderid":5');
    expect(line).toContain('[redacted]');
  });

  it('writes one JSON object per line', () => {
    const written: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((s: string) => { written.push(s); });
    log.info('hello', { a: 1 });
    spy.mockRestore();
    const parsed = JSON.parse(written[0]);
    expect(parsed).toMatchObject({ level: 'info', msg: 'hello', a: 1 });
    expect(typeof parsed.ts).toBe('string');
  });

  it('keeps a stack on an error', () => {
    const written: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((s: string) => { written.push(s); });
    log.error('boom', new Error('it broke'));
    spy.mockRestore();
    const parsed = JSON.parse(written[0]);
    expect(parsed.level).toBe('error');
    expect(parsed.error).toBe('it broke');
    expect(parsed.stack).toContain('it broke');
  });

  it('records timings and reports a percentile', () => {
    resetMetrics();
    observe('db.query', 5);
    observe('db.query', 50);
    const m = metrics();
    expect(m.durations['db.query'].count).toBe(2);
    expect(m.durations['db.query'].max_ms).toBe(50);
    expect(m.durations['db.query'].p95_ms).toBeGreaterThanOrEqual(50);
  });
});
