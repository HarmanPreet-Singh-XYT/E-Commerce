import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import bcrypt from 'bcrypt';

/** Authenticator-app codes (RFC 6238: 6 digits, 30 seconds, SHA-1), which Google Authenticator, 1Password, Authy etc. all speak. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

export const base32Encode = (buf: Buffer): string => {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};
export const base32Decode = (s: string): Buffer => {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
};

export const newSecret = (): string => base32Encode(randomBytes(20));

export const codeAt = (secret: string, step: number): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
};

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP);

/**
 * The step a code matches (this one or one either side, for clock drift), or null. Callers store the step and refuse any
 * step at or below the last one used, so a code that was shoulder-surfed or intercepted cannot be replayed.
 */
export const matchStep = (secret: string, code: string, now = Date.now()): number | null => {
  if (!/^\d{6}$/.test(code)) return null;
  const at = currentStep(now);
  for (const step of [at, at - 1, at + 1]) {
    const expected = codeAt(secret, step);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
  }
  return null;
};

export const otpauthUrl = (secret: string, account: string, issuer: string): string =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

// ---- the secret at rest: AES-256-GCM under a key derived from the server's signing key
const key = () => createHash('sha256').update(`totp:${process.env.JWT_ENCRYPTION_KEY ?? ''}`).digest();
export const sealSecret = (secret: string): string => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map(b => b.toString('base64url')).join('.');
};
export const openSecret = (sealed: string): string => {
  const [iv, tag, data] = sealed.split('.').map(p => Buffer.from(p, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
};

// ---- recovery codes: shown once, kept as hashes, each works once
export const newRecoveryCodes = (n = 10): string[] => Array.from({ length: n }, () => { const b = randomBytes(5).toString('hex'); return `${b.slice(0, 5)}-${b.slice(5)}`; });
const norm = (c: string) => c.trim().toLowerCase().replace(/\s/g, '');
export const hashRecovery = (codes: string[]): string[] => codes.map(c => bcrypt.hashSync(norm(c), 6));
/** Index of the stored hash this code matches, or -1. */
export const findRecovery = (hashes: string[] | null, code: string): number => {
  if (!hashes || !/^[0-9a-f]{5}-?[0-9a-f]{5}$/.test(norm(code))) return -1;
  const c = norm(code).includes('-') ? norm(code) : `${norm(code).slice(0, 5)}-${norm(code).slice(5)}`;
  return hashes.findIndex(h => bcrypt.compareSync(c, h));
};
