import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { inc, log, observe } from '../lib/logger';

/** The id assigned to this request, so every line about it can be tied together. */
export interface ObservedRequest extends Request {
  requestId?: string;
}

/**
 * Gives every request an id, times it, and writes one line when it finishes.
 *
 * The id is echoed back in `x-request-id` (and honoured if a caller supplied one), so a
 * customer can quote it in a support ticket and the exact requests can be found.
 */
export const observeRequests = (req: Request, res: Response, next: NextFunction) => {
  const inbound = req.headers['x-request-id'];
  const id = typeof inbound === 'string' && /^[\w-]{8,64}$/.test(inbound) ? inbound : randomUUID();
  (req as ObservedRequest).requestId = id;
  res.setHeader('x-request-id', id);

  const start = process.hrtime.bigint();
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // The route template (e.g. /api/user/orders/:id) groups requests that are the same
    // endpoint, instead of one counter per order id.
    const route = (req.route?.path ? `${req.baseUrl ?? ''}${req.route.path}` : req.path) || 'unknown';
    inc(`http.${res.statusCode}`);
    inc('http.requests');
    observe(`http.route${route}`, ms);
    if (res.statusCode >= 500) {
      log.error('request failed', undefined, { requestId: id, method: req.method, path: req.originalUrl, status: res.statusCode, ms: Math.round(ms) });
    } else if (res.statusCode === 429) {
      log.warn('rate limited', { requestId: id, method: req.method, path: req.originalUrl, ms: Math.round(ms) });
    } else {
      log.info('request', { requestId: id, method: req.method, path: req.originalUrl, status: res.statusCode, ms: Math.round(ms) });
    }
  };
  res.on('finish', done);
  res.on('close', done);
  next();
};
