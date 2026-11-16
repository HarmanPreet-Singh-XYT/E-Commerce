import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, makeUser, resetData } from './helpers';
import { normalisePath } from '../routes/redirects';
import { setTransport } from '../lib/mailer';

/**
 * URL redirects. Renaming a product broke every link to its old address and there was no
 * way to point the old path at the new one, so shared links and search results 404'd.
 */
describe('url redirects', () => {
  beforeEach(async () => { await resetData(); setTransport(undefined); await dbClear(); });

  const dbClear = async () => {
    const { db } = await import('./helpers');
    await db.query(`DELETE FROM redirects`);
  };

  it('normalises paths so case and a trailing slash do not matter', () => {
    expect(normalisePath('/Product/5/')).toBe('/product/5');
    expect(normalisePath('product/5')).toBe('/product/5');
    expect(normalisePath('  /about  ')).toBe('/about');
    expect(normalisePath('/')).toBe('/');
  });

  it('creates a redirect and resolves it', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/redirects', { fromPath: '/old-widget', toPath: '/product/42' }, a.token);
    expect(created.status).toBe(201);

    const res = await api.get('/api/redirect?path=/old-widget');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ to: '/product/42', status: 301 });
  });

  it('matches regardless of case and a trailing slash', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/redirects', { fromPath: '/Old-Widget', toPath: '/product/42' }, a.token);
    expect((await api.get('/api/redirect?path=/OLD-WIDGET/')).body.to).toBe('/product/42');
  });

  it('counts hits, for the admin report', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/redirects', { fromPath: '/counted', toPath: '/somewhere' }, a.token);
    await api.get('/api/redirect?path=/counted');
    await api.get('/api/redirect?path=/counted');
    // The counter is fire-and-forget; give it a moment.
    await new Promise(r => setTimeout(r, 150));
    const list = await api.get('/api/admin/redirects', a.token);
    expect(list.body.redirects.find((x: any) => x.redirectid === created.body.redirectid).hits).toBe(2);
  });

  it('answers 404 for a path with no redirect', async () => {
    expect((await api.get('/api/redirect?path=/nothing-here')).status).toBe(404);
  });

  it('refuses a second live redirect for the same path', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/redirects', { fromPath: '/dupe', toPath: '/a' }, a.token);
    expect((await api.post('/api/admin/redirects', { fromPath: '/DUPé'.replace('é', 'e'), toPath: '/b' }, a.token)).status).toBe(409);
  });

  it('refuses a javascript: or protocol-relative destination', async () => {
    const a = await makeUser('admin', false);
    expect((await api.post('/api/admin/redirects', { fromPath: '/x', toPath: 'javascript:alert(1)' }, a.token)).status).toBe(400);
    expect((await api.post('/api/admin/redirects', { fromPath: '/y', toPath: '//evil.example.com' }, a.token)).status).toBe(400);
    // A real external URL is fine.
    expect((await api.post('/api/admin/redirects', { fromPath: '/z', toPath: 'https://example.com/new' }, a.token)).status).toBe(201);
  });

  it('stops resolving once switched off', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/redirects', { fromPath: '/toggle', toPath: '/a' }, a.token);
    expect((await api.get('/api/redirect?path=/toggle')).status).toBe(200);
    await api.patch(`/api/admin/redirects/${created.body.redirectid}`, { active: false }, a.token);
    expect((await api.get('/api/redirect?path=/toggle')).status).toBe(404);
  });

  it('deletes a redirect', async () => {
    const a = await makeUser('admin', false);
    const created = await api.post('/api/admin/redirects', { fromPath: '/gone', toPath: '/a' }, a.token);
    expect((await api.delete(`/api/admin/redirects/${created.body.redirectid}`, {}, a.token)).status).toBe(200);
    expect((await api.get('/api/redirect?path=/gone')).status).toBe(404);
  });

  it('keeps the admin list behind the admin role', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/redirects', u.token)).status).toBe(403);
    expect((await api.post('/api/admin/redirects', { fromPath: '/nope', toPath: '/a' }, u.token)).status).toBe(403);
  });

  it('serves the public lookup without a session', async () => {
    const a = await makeUser('admin', false);
    await api.post('/api/admin/redirects', { fromPath: '/public', toPath: '/product/1' }, a.token);
    // No user token: the storefront asks this anonymously.
    expect((await api.get('/api/redirect?path=/public')).status).toBe(200);
  });
});
