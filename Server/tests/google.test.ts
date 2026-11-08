import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, db, makeUser, resetData } from './helpers';

vi.mock('../controller/auth-controller', () => ({ googleProfile: vi.fn() }));
import { googleProfile } from '../controller/auth-controller';
const profile = vi.mocked(googleProfile);

beforeEach(resetData);

describe('Google sign-in and sign-up', () => {
  it('signs an existing customer in and counts Google as proof of their email', async () => {
    const u = await makeUser();
    await db.query(`UPDATE users SET email_verified_at = NULL, signup_unconfirmed = true WHERE userid = $1`, [u.userid]);
    profile.mockResolvedValue({ email: u.email.toUpperCase(), name: 'Whoever', verified: true });
    const res = await api.post('/api/auth/google', { code: 'abc' });
    expect(res.status).toBe(200);
    expect(res.body.userData.userID).toBe(u.userid);
    const row = (await db.query(`SELECT email_verified_at, signup_unconfirmed FROM users WHERE userid = $1`, [u.userid])).rows[0];
    expect(row.email_verified_at).not.toBeNull();
    expect(row.signup_unconfirmed).toBe(false);
  });

  it('refuses a Google account whose email Google has not verified, or a bad code', async () => {
    const u = await makeUser();
    profile.mockResolvedValue({ email: u.email, name: 'x', verified: false });
    expect((await api.post('/api/auth/google', { code: 'abc' })).status).toBe(401);
    profile.mockResolvedValue(null);
    expect((await api.post('/api/auth/google', { code: 'abc' })).status).toBe(401);
  });

  it('lets a new Google user finish sign-up with a phone and birthday, already email-verified', async () => {
    const email = `g${Date.now()}@gmail.test`;
    profile.mockResolvedValue({ email, name: 'Gina Google', verified: true });
    const first = await api.post('/api/auth/google', { code: 'abc' });
    expect(first.status).toBe(404);
    expect(first.body.signupToken).toBeTruthy();
    expect(first.body.email).toBe(email);
    expect(first.body.token).toBeUndefined();

    const bad = await api.post('/api/auth/google/complete', { signupToken: first.body.signupToken, mobile_number: 'nope', dob: '1990-01-01' });
    expect(bad.status).toBe(400);
    const forged = await api.post('/api/auth/google/complete', { signupToken: 'x.y.z', mobile_number: '+15557654321', dob: '1990-01-01' });
    expect(forged.status).toBe(401);

    const done = await api.post('/api/auth/google/complete', { signupToken: first.body.signupToken, mobile_number: '+15557654321', dob: '1990-01-01', promotional: true });
    expect(done.status).toBe(200);
    expect(done.body.token).toBeTruthy();
    const row = (await db.query(`SELECT username, email_verified_at, promotional FROM users WHERE email = $1`, [email])).rows[0];
    expect(row.username).toBe('Gina Google');
    expect(row.email_verified_at).not.toBeNull();
    expect(row.promotional).toBe(true);
    // Signing in with Google now finds the account.
    expect((await api.post('/api/auth/google', { code: 'abc' })).status).toBe(200);
    // The same proof cannot create a second account.
    expect((await api.post('/api/auth/google/complete', { signupToken: first.body.signupToken, mobile_number: '+15551112222', dob: '1990-01-01' })).status).toBe(409);
  });

  it('does not accept a session token or any other JWT as Google sign-up proof', async () => {
    const u = await makeUser();
    const res = await api.post('/api/auth/google/complete', { signupToken: u.token, mobile_number: '+15551112223', dob: '1990-01-01' });
    expect(res.status).toBe(401);
  });
});
