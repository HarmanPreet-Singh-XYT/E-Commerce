import { Request, Response, NextFunction } from 'express';
import { RateLimiterMemory, RateLimiterRedis, RateLimiterAbstract } from 'rate-limiter-flexible';
import { redis } from '../lib/redis';

let seq = 0;
/** A counter that lives in Redis when REDIS_URL is set (falling back to this process's memory if Redis is down), else in memory. */
const makeLimiter = (points: number, duration: number): RateLimiterAbstract => {
  const r = redis();
  const mem = new RateLimiterMemory({ points, duration });
  return r ? new RateLimiterRedis({ storeClient: r, points, duration, keyPrefix: `rl${++seq}`, insuranceLimiter: mem }) : mem;
};

const rateLimiter = makeLimiter(Number(process.env.RATE_LIMIT_PER_SECOND) || 100, 1); // requests per second

// Per-address limiter for authentication endpoints (default 500 per minute; the per-account limits below are the tight ones)
const authRateLimiter = makeLimiter(Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE) || 500, 60);

import { isIP } from 'net';
import { hasValidSecret } from './header_auth';

/**
 * The address rate limits are keyed on. Browsers reach this API through the
 * Next.js server, so the socket address is always that server. It forwards the
 * real visitor's address in x-client-ip, and we believe it ONLY when the
 * request also proves it came from us (the shared secret): otherwise anyone
 * could claim to be a victim's IP and burn that victim's allowance.
 */
export const clientIp = (req: Request): string => {
  const forwarded = req.headers['x-client-ip'];
  if (typeof forwarded === 'string' && isIP(forwarded.trim()) && hasValidSecret(req)) return forwarded.trim();
  return req.ip || req.socket.remoteAddress || 'unknown';
};
const getIP = clientIp;

const rateLimiterMiddleware = (req: Request, res: Response, next: NextFunction) => {
  rateLimiter.consume(getIP(req))
    .then(() => next())
    .catch(() => res.status(429).json({ error: 'Too Many Requests' }));
};

const authRateLimiterMiddleware = (req: Request, res: Response, next: NextFunction) => {
  authRateLimiter.consume(getIP(req))
    .then(() => next())
    .catch(() => res.status(429).json({ error: 'Too many attempts. Please try again later.' }));
};

export { rateLimiterMiddleware as default, authRateLimiterMiddleware };
/**
 * Rate limit keyed by something other than the IP. Behind the Next.js server
 * every browser shares one IP, so IP limits are effectively global; abuse
 * controls that matter (guessing a password, an OTP or a coupon) must be
 * keyed by the account or code being attacked.
 */
const keyedLimiter = (points: number, durationSec: number, keyOf: (req: Request) => string | undefined, message: string) => {
  const limiter = makeLimiter(points, durationSec);
  return (req: Request, res: Response, next: NextFunction) => {
    const key = keyOf(req);
    if (!key) return next();
    limiter.consume(key.toLowerCase().slice(0, 200))
      .then(() => next())
      .catch(() => res.status(429).json({ error: message }));
  };
};
export { keyedLimiter };

const emailOf = (req: Request) => (typeof req.body?.email === 'string' ? req.body.email.trim() : undefined);
/**
 * Sign-in attempts: 10 per account AND address per 15 minutes (so a stranger cannot lock someone else out from their own
 * connection), plus a much higher per-account ceiling that still stops a guessing run spread over many addresses.
 */
const perAccountAndIp = keyedLimiter(10, 15 * 60, req => (emailOf(req) ? `${emailOf(req)}|${clientIp(req)}` : undefined), 'Too many attempts. Please try again later.');
const perAccount = keyedLimiter(100, 15 * 60, emailOf, 'Too many attempts. Please try again later.');
export const signinLimiter = (req: Request, res: Response, next: NextFunction) => perAccountAndIp(req, res, err => (err ? next(err) : perAccount(req, res, next)));
/** 5 OTP emails per account per hour (stops mail-bombing a victim). */
export const otpSendLimiter = keyedLimiter(5, 60 * 60, emailOf, 'Too many attempts. Please try again later.');
/** 20 coupon checks per customer per 10 minutes (stops code guessing). */
export const couponLimiter = keyedLimiter(20, 10 * 60, req => (req.userId ? `coupon:${req.userId}` : undefined), 'Too many coupon attempts. Please try again later.');
/** 5 contact-form messages per sender address per hour (keyed on the caller, not a field they can change). */
export const contactLimiter = keyedLimiter(5, 60 * 60, req => `contact:${clientIp(req)}`, 'Too many messages. Please try again later.');
