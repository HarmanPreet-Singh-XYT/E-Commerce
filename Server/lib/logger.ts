/**
 * Structured logging and metrics.
 *
 * The server used to log with bare console.log and ad-hoc prefixes, so there was nothing
 * to alert on and nothing to debug an incident with. This gives every request an id, emits
 * one JSON line per request, and keeps in-process counters a scrape can read.
 *
 * Deliberately dependency-free: one JSON line to stdout is what every log shipper
 * (CloudWatch, Loki, Datadog, journald) already understands.
 */

export type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL as Level) ?? (process.env.NODE_ENV === 'production' ? 'info' : 'info')] ?? LEVELS.info;

/** Fields that must never reach a log line, however they are spelled. */
const REDACT = /pass(word)?|secret|token|otp|authorization|cookie|card|cvv|cvc|api[_-]?key/i;

const redact = (value: unknown, depth = 0): unknown => {
  if (depth > 4) return '[deep]';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map(v => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACT.test(k)) { out[k] = '[redacted]'; continue; }
    out[k] = redact(v, depth + 1);
  }
  return out;
};

export interface LogFields { [key: string]: unknown }

const emitLine = (level: Level, message: string, fields?: LogFields) => {
  if (LEVELS[level] < threshold) return;
  const line = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
  };
  // A single JSON line keeps multi-line errors from being split by the shipper.
  const text = JSON.stringify(line);
  if (level === 'error') console.error(text); else if (level === 'warn') console.warn(text); else console.log(text);
};

export const log = {
  debug: (msg: string, fields?: LogFields) => emitLine('debug', msg, fields),
  info: (msg: string, fields?: LogFields) => emitLine('info', msg, fields),
  warn: (msg: string, fields?: LogFields) => emitLine('warn', msg, fields),
  error: (msg: string, err?: unknown, fields?: LogFields) => {
    const detail = err instanceof Error ? { error: err.message, stack: err.stack } : err !== undefined ? { error: String(err) } : {};
    emitLine('error', msg, { ...detail, ...(fields ?? {}) });
  },
};

// ------------------------------------------------------------------ metrics

const counters = new Map<string, number>();
const histograms = new Map<string, { count: number; sum: number; max: number; buckets: Map<number, number> }>();
const DURATION_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500];

export const inc = (name: string, by = 1): void => {
  counters.set(name, (counters.get(name) ?? 0) + by);
};

export const observe = (name: string, ms: number): void => {
  const h = histograms.get(name) ?? { count: 0, sum: 0, max: 0, buckets: new Map(DURATION_BUCKETS.map(b => [b, 0])) };
  h.count += 1;
  h.sum += ms;
  h.max = Math.max(h.max, ms);
  for (const b of DURATION_BUCKETS) if (ms <= b) h.buckets.set(b, (h.buckets.get(b) ?? 0) + 1);
  histograms.set(name, h);
};

/** The counters and timings, for a /metrics scrape or the admin dashboard. */
export const metrics = () => ({
  uptime_seconds: Math.round(process.uptime()),
  memory: (() => { const m = process.memoryUsage(); return { rss_mb: Math.round(m.rss / 1048576), heap_used_mb: Math.round(m.heapUsed / 1048576) }; })(),
  counters: Object.fromEntries([...counters].sort()),
  durations: Object.fromEntries([...histograms].map(([k, h]) => [k, {
    count: h.count,
    avg_ms: h.count ? Math.round((h.sum / h.count) * 10) / 10 : 0,
    max_ms: h.max,
    p50_ms: firstBucket(h, 0.5),
    p95_ms: firstBucket(h, 0.95),
  }])),
});

/** Approximate percentile from the fixed buckets: good enough to alert on, cheap to keep. */
const firstBucket = (h: { count: number; buckets: Map<number, number> }, q: number): number | null => {
  const target = h.count * q;
  for (const [bucket, n] of [...h.buckets].sort((a, b) => a[0] - b[0])) if (n >= target) return bucket;
  return h.count ? DURATION_BUCKETS[DURATION_BUCKETS.length - 1] : null;
};

/** Test helper: forget everything counted so far. */
export const resetMetrics = (): void => { counters.clear(); histograms.clear(); };
