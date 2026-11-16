import { describe, expect, it } from 'vitest';
import { preflight } from '../lib/preflight';

const good = { NODE_ENV: 'production', JWT_ENCRYPTION_KEY: 'k'.repeat(40), API_SECRET: 's'.repeat(30), DB_PASS: 'a-real-password', STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_WEBHOOK_SECRET: 'whsec_abc', SMTP_HOST: 'smtp.example.com', SMTP_USER: 'me', FRONTEND_SERVER_ORIGIN: 'https://shop.example.com' };

describe('start-up checks', () => {
  it('passes a proper production setup with nothing to report', () => {
    expect(preflight(good)).toEqual({ errors: [], warnings: [] });
  });
  it('blocks production when a secret is missing, short or a placeholder', () => {
    expect(preflight({ ...good, JWT_ENCRYPTION_KEY: 'your_jwt_encryption_key' }).errors).toHaveLength(1);
    expect(preflight({ ...good, API_SECRET: 'short' }).errors).toHaveLength(1);
    expect(preflight({ ...good, DB_PASS: 'postgres' }).errors).toHaveLength(1);
    expect(preflight({ NODE_ENV: 'production' }).errors.length).toBeGreaterThanOrEqual(3);
  });
  it('only warns outside production, so development still starts', () => {
    const r = preflight({ ...good, NODE_ENV: undefined, JWT_ENCRYPTION_KEY: 'x' });
    expect(r.errors).toEqual([]);
    expect(r.warnings.some(w => w.includes('JWT_ENCRYPTION_KEY'))).toBe(true);
  });
  it('warns about features that will quietly not work', () => {
    const r = preflight({ ...good, SMTP_HOST: undefined });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
  it('blocks production without the Stripe webhook secret or the storefront origin', () => {
    expect(preflight({ ...good, STRIPE_WEBHOOK_SECRET: undefined }).errors).toHaveLength(1);
    expect(preflight({ ...good, FRONTEND_SERVER_ORIGIN: undefined }).errors).toHaveLength(1);
    expect(preflight({ ...good, NODE_ENV: undefined, STRIPE_WEBHOOK_SECRET: undefined }).errors).toEqual([]);
  });
});
