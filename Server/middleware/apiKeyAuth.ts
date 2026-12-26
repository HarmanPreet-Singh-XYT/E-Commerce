import { Request, Response, NextFunction } from 'express';
import { client } from '../data/DB';
import { allows, touchApiKey, verifyApiKey, type Scope } from '../lib/apiKeys';
import { hasValidSecret } from './header_auth';

/** The key a request presented, once verified. */
export interface ApiKeyRequest extends Request {
  apiKeyId?: number;
  apiScopes?: string;
}

/**
 * Authenticates an integration by its own API key instead of the store's internal secret.
 *
 * The store's own Next.js server keeps using x-api-secret; this is the second, scoped path
 * that a third party uses, so an ERP can read orders without being able to see customers
 * or change prices.
 */
export const requireApiKey = (scope: Scope | null) => async (req: Request, res: Response, next: NextFunction) => {
  // Our own server still gets in on the shared secret, which it needs for the admin app.
  if (hasValidSecret(req)) return next();

  const header = req.headers.authorization;
  const raw = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!raw) return res.status(401).json({ error: 'Missing API key' });

  try {
    const key = await verifyApiKey(client, raw);
    // Same answer for unknown, revoked and expired keys, so a key cannot be probed.
    if (!key) return res.status(401).json({ error: 'Invalid API key' });
    if (scope !== null && !allows(key.scopes, scope)) return res.status(403).json({ error: `This key does not have the ${scope} scope` });
    (req as ApiKeyRequest).apiKeyId = key.keyid;
    (req as ApiKeyRequest).apiScopes = key.scopes;
    touchApiKey(client, key.keyid);
    next();
  } catch (err) {
    console.error('[api]: key check failed', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
};
