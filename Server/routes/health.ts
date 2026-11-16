import { Router, Request, Response } from 'express';
import { client } from '../data/DB';
import { metrics } from '../lib/logger';
import { getStorage } from '../lib/storage';
import { timingSafeEqual } from 'crypto';
import { hasValidSecret } from '../middleware/header_auth';
import { redisDescribe } from '../lib/redis';

/**
 * Liveness and readiness for a load balancer or orchestrator.
 *
 * These sit before the shared-secret middleware: a health check has no secret, and it
 * must answer even when the rest of the app is unhealthy. They expose nothing sensitive.
 */
const router = Router();

/** Liveness: is this process up? Deliberately does no I/O, so a slow database doesn't kill the pod. */
router.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', uptime_seconds: Math.round(process.uptime()) });
});

/**
 * Readiness: can this instance actually serve traffic? Checks the one thing every
 * request needs — the database — and reports the rest without failing on it, because
 * a broken image store should not take the whole shop out of rotation.
 */
router.get('/ready', async (_req: Request, res: Response) => {
  const checks: Record<string, { ok: boolean; detail?: string }> = {};
  const started = Date.now();
  try {
    await client.query('SELECT 1');
    checks.database = { ok: true, detail: `${Date.now() - started}ms` };
  } catch (err) {
    checks.database = { ok: false, detail: 'unreachable' };
    console.error('[ready]: database check failed', (err as Error).message);
  }
  try {
    checks.storage = { ok: true, detail: getStorage().describe() };
  } catch (err) {
    checks.storage = { ok: false, detail: 'unavailable' };
    console.error('[ready]: storage check failed', (err as Error).message);
  }
  checks.limits = { ok: true, detail: redisDescribe() };
  checks.mail = { ok: !!process.env.SMTP_HOST, detail: process.env.SMTP_HOST ? 'configured' : 'not configured (emails are skipped)' };
  checks.stripe = { ok: !!process.env.STRIPE_SECRET_KEY, detail: process.env.STRIPE_SECRET_KEY ? 'configured' : 'not configured' };

  // Only the database decides readiness: everything else degrades gracefully by design.
  const ready = checks.database.ok;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not ready', checks });
});

/** Counters and timings for a scrape. Needs `Authorization: Bearer $METRICS_TOKEN` (or the API secret); with neither configured it is closed. */
router.get('/metrics', (req: Request, res: Response) => {
  const token = process.env.METRICS_TOKEN;
  const given = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
  const ok = hasValidSecret(req) || (!!token && given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token)));
  if (!ok) return res.status(401).json({ error: 'Unauthorized' });
  res.json(metrics());
});

export default router;
