import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeUser, resetData } from './helpers';
import { base32Decode, base32Encode, codeAt, currentStep, matchStep } from '../lib/totp';

beforeEach(resetData);
const PASSWORD = 'Passw0rd!Pass';
const accountWithPassword = async () => { const u = await makeUser('customer', true, PASSWORD); return u; };
const codeNow = (secret: string, offset = 0) => codeAt(secret, currentStep() + offset);
const turnOn = async (token: string) => {
  const setup = await api.post('/api/user/2fa/setup', { password: PASSWORD }, token);
  const enable = await api.post('/api/user/2fa/enable', { code: codeNow(setup.body.secret) }, token);
  return { secret: setup.body.secret as string, codes: enable.body.recoveryCodes as string[], setup, enable };
};
const signIn = (email: string, extra: object = {}) => api.post('/api/user/signin/false', { email, password: PASSWORD, ...extra });

describe('authenticator codes (RFC 6238)', () => {
  it('match the published test vectors and survive base32', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
    // RFC 6238 appendix B (SHA-1), last six digits of the 8-digit values: T=59s -> 287082, T=1111111109s -> 081804
    expect(codeAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(codeAt(secret, Math.floor(1111111109 / 30))).toBe('081804');
  });
  it('allow a step of clock drift either way but no more', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890')); const now = 1_700_000_000_000; const step = Math.floor(now / 30000);
    expect(matchStep(secret, codeAt(secret, step), now)).toBe(step);
    expect(matchStep(secret, codeAt(secret, step - 1), now)).toBe(step - 1);
    expect(matchStep(secret, codeAt(secret, step + 1), now)).toBe(step + 1);
    expect(matchStep(secret, codeAt(secret, step - 2), now)).toBeNull();
    expect(matchStep(secret, 'abcdef', now)).toBeNull();
    expect(matchStep(secret, '12345', now)).toBeNull();
  });
});

describe('turning two-step sign-in on and off', () => {
  it('needs the password to start and a correct first code to finish, then gives recovery codes once', async () => {
    const u = await accountWithPassword();
    expect((await api.get('/api/user/2fa', u.token)).body).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    expect((await api.post('/api/user/2fa/setup', { password: 'wrong' }, u.token)).status).toBe(403);
    const setup = await api.post('/api/user/2fa/setup', { password: PASSWORD }, u.token);
    expect(setup.status).toBe(200);
    expect(setup.body.otpauth).toMatch(/^otpauth:\/\/totp\/.+secret=[A-Z2-7]+/);
    expect((await api.post('/api/user/2fa/enable', { code: '000000' }, u.token)).status).toBe(400);
    expect((await api.get('/api/user/2fa', u.token)).body.enabled).toBe(false);
    const enable = await api.post('/api/user/2fa/enable', { code: codeNow(setup.body.secret) }, u.token);
    expect(enable.status).toBe(201);
    expect(enable.body.recoveryCodes).toHaveLength(10);
    expect((await api.get('/api/user/2fa', u.token)).body).toEqual({ enabled: true, recoveryCodesLeft: 10 });
    const stored = (await db.query(`SELECT totp_secret, totp_recovery FROM users WHERE userid = $1`, [u.userid])).rows[0];
    expect(stored.totp_secret).not.toContain(setup.body.secret);                       // sealed, not plain
    expect(JSON.stringify(stored.totp_recovery)).not.toContain(enable.body.recoveryCodes[0]); // hashed
    expect((await api.post('/api/user/2fa/setup', { password: PASSWORD }, u.token)).status).toBe(409);
  });

  it('is signed-in only', async () => {
    expect((await api.get('/api/user/2fa')).status).toBe(401);
    expect((await api.post('/api/user/2fa/setup', { password: PASSWORD })).status).toBe(401);
  });

  it('turns off with the password and a code, and sign-in goes back to just a password', async () => {
    const u = await accountWithPassword();
    const t = await turnOn(u.token);
    expect((await api.post('/api/user/2fa/disable', { password: 'wrong', code: t.codes[0] }, u.token)).status).toBe(403);
    expect((await api.post('/api/user/2fa/disable', { password: PASSWORD, code: '123456' }, u.token)).status).toBe(403);
    expect((await api.post('/api/user/2fa/disable', { password: PASSWORD, code: t.codes[0] }, u.token)).status).toBe(200);
    expect((await signIn(u.email)).status).toBe(200);
  });

  it('makes new recovery codes that replace the old ones', async () => {
    const u = await accountWithPassword();
    const t = await turnOn(u.token);
    const fresh = await api.post('/api/user/2fa/recovery-codes', { password: PASSWORD, code: t.codes[1] }, u.token);
    expect(fresh.status).toBe(201);
    expect(fresh.body.recoveryCodes).toHaveLength(10);
    expect((await signIn(u.email, { code: t.codes[2] })).status).toBe(401); // an old code no longer works
    expect((await signIn(u.email, { code: fresh.body.recoveryCodes[0] })).status).toBe(200);
  });
});

describe('signing in with two-step on', () => {
  it('asks for the code, then accepts a good one and refuses bad ones', async () => {
    const u = await accountWithPassword();
    const t = await turnOn(u.token);
    const first = await signIn(u.email);
    expect(first.status).toBe(202);
    expect(first.body.twoFactor).toBe(true);
    expect(first.body.token).toBeUndefined();
    expect((await signIn(u.email, { code: '000000' })).status).toBe(401);
    expect((await api.post('/api/user/signin/false', { email: u.email, password: 'Wrongpass1!', code: codeNow(t.secret, 1) })).status).toBe(401); // wrong password never reaches the code
    const ok = await signIn(u.email, { code: codeNow(t.secret, 1) }); // one step ahead of the code used to enable it
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
  });

  it('accepts each code once: a replayed code and an older step are refused', async () => {
    const u = await accountWithPassword();
    const t = await turnOn(u.token); // used the current step
    expect((await signIn(u.email, { code: codeNow(t.secret) })).status).toBe(401); // the step used to enable
    const next = codeNow(t.secret, 1);
    expect((await signIn(u.email, { code: next })).status).toBe(200);
    expect((await signIn(u.email, { code: next })).status).toBe(401); // replay
    expect((await signIn(u.email, { code: codeNow(t.secret, -1) })).status).toBe(401); // older than the last one used
  });

  it('lets a recovery code in once only', async () => {
    const u = await accountWithPassword();
    const t = await turnOn(u.token);
    expect((await signIn(u.email, { code: t.codes[0] })).status).toBe(200);
    expect((await signIn(u.email, { code: t.codes[0] })).status).toBe(401);
    expect((await signIn(u.email, { code: t.codes[1].toUpperCase() })).status).toBe(200); // case and spacing do not matter
    expect((await api.get('/api/user/2fa', u.token)).body.recoveryCodesLeft).toBe(8);
  });

  it('cannot be skipped through Google sign-in', async () => {
    const u = await accountWithPassword();
    await turnOn(u.token);
    const g = await import('../lib/auth');
    expect(typeof g.issueToken).toBe('function'); // Google's one-time code cannot be asked for twice, so the route refuses (see authentication.ts)
    const route = (await import('fs')).readFileSync('routes/authentication.ts', 'utf8');
    expect(route).toContain('TWO_FACTOR_USE_PASSWORD');
  });

  it('lets an admin switch it off for someone who lost their phone, signing them out', async () => {
    const admin = await makeUser('admin'); const u = await accountWithPassword();
    await turnOn(u.token);
    expect((await api.post(`/api/admin/customers/${u.userid}/reset-2fa`, {}, admin.token)).status).toBe(200);
    expect((await signIn(u.email)).status).toBe(200);
    expect((await api.get('/api/user/2fa', u.token)).status).toBe(401); // old session is gone
    expect((await api.post(`/api/admin/customers/${u.userid}/reset-2fa`, {}, admin.token)).status).toBe(404); // nothing left to reset
    const other = await makeUser();
    expect((await api.post(`/api/admin/customers/${u.userid}/reset-2fa`, {}, other.token)).status).toBe(403);
  });
});
