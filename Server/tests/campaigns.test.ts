import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeUser, resetData } from './helpers';
import { setTransport } from '../lib/mailer';

/**
 * The store could collect newsletter subscribers but had no way to mail them.
 * These pin the sender: who it reaches, that a re-send cannot double-mail anyone,
 * and that an unsubscribe is honoured.
 */
const admin = async () => {
  const a = await makeUser('admin', false);
  return a;
};

const makeCampaign = async (token: string, over: Partial<{ title: string; subject: string; body: string; audience: string }> = {}) => {
  const res = await api.post('/api/admin/email-campaigns', {
    title: over.title ?? 'TEST Spring offer',
    subject: over.subject ?? 'Our spring offer',
    body: over.body ?? 'Everything is 20% off this week.',
    audience: over.audience ?? 'all',
  }, token);
  return res;
};

const subscribe = async (email: string) => {
  await db.query(
    `INSERT INTO newsletter_subscribers (email, status, confirmed_at) VALUES ($1,'confirmed',now())
     ON CONFLICT (lower(email)) DO UPDATE SET unsubscribed_at = NULL, status = 'confirmed'`, [email]);
};

describe('email campaigns', () => {
  beforeEach(async () => { await resetData(); await db.query(`DELETE FROM email_campaigns`); await db.query(`DELETE FROM newsletter_subscribers`); });

  it('creates a draft and reports how large each audience is', async () => {
    const a = await admin();
    await subscribe('reader@test.local');
    const res = await makeCampaign(a.token);
    expect(res.status).toBe(201);
    expect(res.body.campaign.status).toBe('draft');

    const list = await api.get('/api/admin/email-campaigns', a.token);
    expect(list.status).toBe(200);
    expect(list.body.audienceSizes.subscribers).toBeGreaterThanOrEqual(1);
  });

  it('builds the recipient list without sending anything', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    await subscribe('two@test.local');
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;

    const prep = await api.post(`/api/admin/email-campaigns/${c.campaignid}/prepare`, {}, a.token);
    expect(prep.status).toBe(200);
    expect(prep.body.matched).toBe(2);
    // Preparing is not sending.
    expect((await db.query(`SELECT count(*)::int n FROM email_log`)).rows[0].n).toBe(0);
  });

  it('sends to every subscriber, once each', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    await subscribe('two@test.local');
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);

    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    const res = await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(res.status).toBe(200);
    expect(res.body.sent).toBe(2);
    expect(sent.map(m => m.to).sort()).toEqual(['one@test.local', 'two@test.local']);
    expect(res.body.campaign.status).toBe('sent');
  });

  it('never mails the same address twice, even if send is called again', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    let count = 0;
    setTransport({ sendMail: async () => { count++; return {}; } } as any);

    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    const afterFirst = count;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(count).toBe(afterFirst);
    expect(afterFirst).toBe(1);
  });

  it('honours an unsubscribe', async () => {
    const a = await admin();
    await subscribe('stays@test.local');
    await db.query(
      `INSERT INTO newsletter_subscribers (email, status, confirmed_at, unsubscribed_at)
       VALUES ('left@test.local','confirmed',now(),now())`);
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);

    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(sent.map(m => m.to)).toEqual(['stays@test.local']);
  });

  it('skips unsubscribed accounts even when the audience is everyone', async () => {
    const a = await admin();
    const u = await makeUser('customer', false);
    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [u.userid]);
    await db.query(
      `INSERT INTO newsletter_subscribers (email, status, confirmed_at, unsubscribed_at)
       VALUES ($1,'confirmed',now(),now())`, [u.email]);
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m.to); return {}; } } as any);
    const c = (await makeCampaign(a.token, { audience: 'all' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    // Other accounts in the fixture may legitimately receive it; this one opted out.
    expect(sent).not.toContain(u.email);
  });

  it('includes one-click unsubscribe in every message', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(sent[0].html).toContain('/unsubscribe?newsletter=');
  });

  it('records a send the mail server rejects, without marking it sent', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    setTransport({ sendMail: async () => { throw new Error('SMTP down'); } } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    const res = await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(res.body.sent).toBe(0);
    expect(res.body.campaign.failed_count).toBe(1);
    const rows = (await db.query(`SELECT status FROM email_campaign_recipients WHERE campaignid = $1`, [c.campaignid])).rows;
    expect(rows[0].status).toBe('failed');
  });

  it('refuses to edit a campaign that has already gone out', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    setTransport({ sendMail: async () => ({}) } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    const patched = await api.patch(`/api/admin/email-campaigns/${c.campaignid}`, { subject: 'Changed my mind' }, a.token);
    expect(patched.status).toBe(409);
  });

  it('keeps a sent campaign as a record instead of deleting it', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    setTransport({ sendMail: async () => ({}) } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect((await api.delete(`/api/admin/email-campaigns/${c.campaignid}`, {}, a.token)).status).toBe(409);
  });

  it('cancels a draft, and sends nothing afterwards', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    let count = 0;
    setTransport({ sendMail: async () => { count++; return {}; } } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    expect((await api.post(`/api/admin/email-campaigns/${c.campaignid}/cancel`, {}, a.token)).status).toBe(200);
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(count).toBe(0);
  });

  it('sends a test to one address without touching the real list', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers' })).body.campaign;
    const res = await api.post(`/api/admin/email-campaigns/${c.campaignid}/test`, { email: 'me@test.local' }, a.token);
    expect(res.status).toBe(200);
    expect(sent.map(m => m.to)).toEqual(['me@test.local']);
    expect((await db.query(`SELECT status FROM email_campaigns WHERE campaignid = $1`, [c.campaignid])).rows[0].status).toBe('draft');
  });

  it('reports a clear error when the mail server is not configured', async () => {
    const a = await admin();
    setTransport(null);
    const c = (await makeCampaign(a.token)).body.campaign;
    const res = await api.post(`/api/admin/email-campaigns/${c.campaignid}/test`, { email: 'me@test.local' }, a.token);
    expect(res.status).toBe(503);
  });

  it('is admin-only', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/email-campaigns', u.token)).status).toBe(403);
    expect((await makeCampaign(u.token)).status).toBe(403);
  });

  it('escapes the message body rather than letting it inject markup', async () => {
    const a = await admin();
    await subscribe('one@test.local');
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); return {}; } } as any);
    const c = (await makeCampaign(a.token, { audience: 'subscribers', body: '<script>alert(1)</script>' })).body.campaign;
    await api.post(`/api/admin/email-campaigns/${c.campaignid}/send-all`, {}, a.token);
    expect(sent[0].html).not.toContain('<script>');
    expect(sent[0].html).toContain('&lt;script&gt;');
  });
});
