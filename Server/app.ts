import express, { Express, NextFunction, Request, Response } from 'express';
import { log } from './lib/logger';
import bodyParser from 'body-parser';
import cors from 'cors';
import helmet from 'helmet';
import routes from './routes';
import webhooks from './routes/webhooks';
import rateLimiterMiddleware from './middleware/rateLimit';
import authenticateToken from './middleware/header_auth';
import { observeRequests } from './middleware/observe';
import health from './routes/health';
import { demoGuard } from './lib/demo';

/** Builds the Express app without listening, so tests can drive it with supertest. */
export const createApp = (): Express => {
  const app: Express = express();
  // Only trust X-Forwarded-For from proxies you operate (e.g. TRUST_PROXY=loopback or 1). The default
  // trusts none, so clients can't spoof their address to dodge rate limits.
  const trust = process.env.TRUST_PROXY;
  app.set('trust proxy', trust === undefined || trust === '' || trust === 'false' ? false : /^\d+$/.test(trust) ? Number(trust) : trust === 'true' ? true : trust);

  // Every request gets an id and is timed, before anything can reject it.
  app.use(observeRequests);

  // Health and metrics are mounted before auth: a load balancer has no secret, and a
  // liveness probe has to answer even when the rest of the app is unhealthy.
  app.use(health);

  // Stripe calls this directly: it has no x-api-secret and needs the raw
  // body for signature verification, so it mounts before auth and JSON parsing.
  app.use('/api/webhooks/stripe', webhooks);

  app.use(rateLimiterMiddleware);
  // Product CSV imports are the one request that is legitimately larger than a form.
  // Keep the raw bytes so social webhooks can verify their signatures.
  const capture = (req: Request & { rawBody?: Buffer }, _res: unknown, buf: Buffer) => { req.rawBody = buf; };
  const small = bodyParser.json({ limit: '100kb', verify: capture }), large = bodyParser.json({ limit: '1100kb', verify: capture });
  app.use((req, res, next) => (/\/(seller|admin)\/products\/import$/.test(req.path) ? large : small)(req, res, next));
  app.use(helmet());
  app.use(express.urlencoded({ extended: false }));
  app.use(cors({
    origin: process.env.FRONTEND_SERVER_ORIGIN as string,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
  }));
  app.use(authenticateToken);
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({ message: 'Success' });
  });
  app.use(demoGuard);
  app.use('/api', routes);
  // Anything that reached here with an error: log the cause with the request id, answer without internals.
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.status ?? err?.statusCode) || 500;
    const requestId = (req as Request & { requestId?: string }).requestId;
    if (status >= 500) log.error('unhandled error', err, { requestId, method: req.method, path: req.originalUrl });
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: status >= 500 ? 'Internal Server Error' : 'Bad Request', requestId });
  });
  return app;
};
