import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeUser, resetData } from './helpers';
import { issueFormToken, judgeForm } from '../lib/botguard';

beforeEach(async () => { await resetData(); await db.query(`DELETE FROM contact_queries WHERE name LIKE 'TEST %'`); process.env.BOT_PROTECTION = 'on'; process.env.BOT_MIN_SECONDS = '2'; });
afterEach(() => { process.env.BOT_PROTECTION = 'off'; delete process.env.BOT_MIN_SECONDS; });

const old = () => issueFormToken(Date.now() - 10_000); // a token from a form shown ten seconds ago
const contact = (extra: object = {}) => ({ name: 'TEST Visitor', email: 'visitor@example.com', phone: '+44 7911123456', method: 'email', message: 'Hello there, I have a question.', ...extra });

describe('form tokens', () => {
  it('accept a person, refuse scripts that are too quick, too old, forged or trapped', () => {
    const now = Date.now();
    expect(judgeForm({ form_token: issueFormToken(now - 5_000) }, now)).toBe('ok');
    expect(judgeForm({ form_token: issueFormToken(now - 500) }, now)).toBe('invalid');            // filled in half a second
    expect(judgeForm({ form_token: issueFormToken(now - 3 * 3600_000) }, now)).toBe('invalid');    // stale
    expect(judgeForm({ form_token: issueFormToken(now + 60_000) }, now)).toBe('invalid');          // from the future
    expect(judgeForm({}, now)).toBe('invalid');
    expect(judgeForm({ form_token: 'a.b.c' }, now)).toBe('invalid');
    const t = issueFormToken(now - 5_000).split('.');
    expect(judgeForm({ form_token: `${Number(t[0]) - 100000}.${t[1]}.${t[2]}` }, now)).toBe('invalid'); // timestamp edited
    expect(judgeForm({ form_token: issueFormToken(now - 5_000), hp_extra: 'http://spam' }, now)).toBe('trap');
    process.env.BOT_PROTECTION = 'off';
    expect(judgeForm({}, now)).toBe('ok');
  });
});

describe('public forms', () => {
  it('serve a token to anyone', async () => {
    const r = await api.get('/api/form-token');
    expect(r.status).toBe(200);
    expect(r.body.token.split('.')).toHaveLength(3);
  });

  it('contact: refused without a token, saved with one, ignored when the trap is filled', async () => {
    expect((await api.post('/api/contact', contact())).status).toBe(400);
    expect((await api.post('/api/contact', contact({ form_token: old() }))).status).toBe(200);
    const spam = await api.post('/api/contact', contact({ form_token: old(), hp_extra: 'http://spam.example', name: 'TEST Spammer' }));
    expect(spam.status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE name = 'TEST Spammer'`)).rows[0].n).toBe(0);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE name = 'TEST Visitor'`)).rows[0].n).toBe(1);
  });

  it('sign-up: no account without a token, an account with one, none when the trap is filled', async () => {
    const body = (email: string, extra: object = {}) => ({ userName: 'Test Person', email, password: 'Passw0rd!Pass', mobile_number: `+44 79${String(Date.now()).slice(-8)}`, dob: '1990-05-05', ...extra });
    expect((await api.post('/api/user/signup/false', body('bot1@example.com'))).status).toBe(400);
    expect((await api.post('/api/user/signup/false', body('bot2@example.com', { form_token: old(), hp_extra: 'x' }))).status).toBe(200);
    expect((await api.post('/api/user/signup/false', body('human@example.com', { form_token: old() }))).status).toBe(200);
    const made = (await db.query(`SELECT email FROM users WHERE email IN ('bot1@example.com','bot2@example.com','human@example.com')`)).rows.map(r => r.email);
    expect(made).toEqual(['human@example.com']);
  });

  it('seller application: needs a token too', async () => {
    const u = await makeUser();
    expect((await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST Botshop' }, u.token)).status).toBe(400);
    expect((await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST Botshop', form_token: old() }, u.token)).status).toBe(201);
  });
});
