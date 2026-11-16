import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client } from '../data/DB';

type Db = Pool | PoolClient;

/**
 * API keys for integrations.
 *
 * A key is shown once, at creation, and only its SHA-256 hash is stored. That is enough
 * because a key is a bearer token with no per-request derivation: losing the hash loses
 * nothing, since the key itself cannot be recovered from it.
 */

export type Scope =
  | 'orders:read' | 'orders:write' | 'products:read' | 'products:write'
  | 'customers:read' | 'inventory:read' | 'inventory:write' | '*';

const ALL_SCOPES: Scope[] = [
  'orders:read', 'orders:write', 'products:read', 'products:write',
  'customers:read', 'inventory:read', 'inventory:write',
];

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

export interface ApiKey {
  keyid: number;
  name: string;
  scopes: string;
  active: boolean;
  last_used_at: Date | null;
  expires_at: Date | null;
}

/** Creates a key and returns the plaintext exactly once. */
export const createApiKey = async (db: Db, p: { name: string; scopes: string[]; expiresAt?: string | null; createdBy?: number | null }): Promise<{ keyid: number; key: string; prefix: string }> => {
  const scopes = p.scopes.filter(s => s === '*' || ALL_SCOPES.includes(s as Scope));
  if (scopes.length === 0) throw Object.assign(new Error('INVALID_SCOPE'), { code: 'INVALID_SCOPE' });
  const key = `sk_${randomBytes(32).toString('base64url')}`;
  const prefix = key.slice(0, 11);
  const row = (await db.query(
    `INSERT INTO api_keys (name, key_hash, key_prefix, scopes, expires_at, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING keyid`,
    [p.name, hash(key), prefix, scopes.join(' '), p.expiresAt ?? null, p.createdBy ?? null])).rows[0];
  return { keyid: row.keyid, key, prefix };
};

/** True when a key's scope string permits the scope being asked for. */
export const allows = (scopes: string, needed: Scope): boolean => {
  const list = scopes.split(/\s+/).filter(Boolean);
  if (list.includes('*')) return true;
  if (list.includes(needed)) return true;
  // 'orders:write' implies 'orders:read'.
  const [resource] = needed.split(':');
  return needed.endsWith(':read') && list.includes(`${resource}:write`);
};

/**
 * Resolves a presented key. Returns null for unknown, inactive, expired or malformed keys,
 * and never reveals which, so a key cannot be probed.
 */
export const verifyApiKey = async (db: Db, key: string): Promise<{ keyid: number; scopes: string } | null> => {
  if (!/^sk_[A-Za-z0-9_-]{20,}$/.test(key)) return null;
  const rows = (await db.query(
    `SELECT keyid, scopes, active, expires_at FROM api_keys WHERE key_hash = $1`, [hash(key)])).rows;
  const row = rows[0];
  if (!row || !row.active) return null;
  if (row.expires_at && new Date(row.expires_at) < new Date()) return null;
  return { keyid: row.keyid, scopes: row.scopes };
};

/** Records that a key was used, so an admin can spot one that is no longer in use. */
export const touchApiKey = (db: Db, keyid: number): void => {
  void db.query(`UPDATE api_keys SET last_used_at = now() WHERE keyid = $1`, [keyid]).catch(() => {});
};

/** Constant-time comparison, used by the webhook signature verifier on the receiving side. */
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const signPayload = (secret: string, body: string): string =>
  createHmac('sha256', secret).update(body).digest('hex');

export { ALL_SCOPES };
export const hashSecret = hash;
