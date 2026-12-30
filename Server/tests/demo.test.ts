import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, db, makeUser } from './helpers';
import { DEMO_EMAIL, ensureDemoAccount, maskPrivate } from '../lib/demo';

let token: string;
beforeAll(async () => {
  process.env.DEMO_MODE = 'true';
  await ensureDemoAccount();
  token = (await api.post('/api/user/demo-signin')).body.token;
});
afterAll(async () => {
  delete process.env.DEMO_MODE;
  await db.query(`DELETE FROM users WHERE email = $1`, [DEMO_EMAIL]);
});

describe('demo account', () => {
  it('can read the admin area', async () => {
    const me = await api.get('/api/admin/me', token);
    expect(me.body).toMatchObject({ role: 'admin' });
    expect((await api.get('/api/admin/orders', token)).status).toBe(200);
    expect((await api.get('/api/admin/settings', token)).status).toBe(200);
  });

  it('cannot change anything', async () => {
    const count = async () => Number((await db.query(`SELECT count(*) FROM coupons`)).rows[0].count);
    const before = await count();
    for (const r of [
      await api.post('/api/admin/coupons', { code: 'T_DEMO', discount: 10 }, token),
      await api.put('/api/admin/settings', {}, token),
      await api.delete('/api/admin/products/1', {}, token),
      await api.post('/api/admin/api-keys', { name: 'x' }, token),
      await api.post('/api/product/create', {}, token),
      await api.post('/api/user/logout', {}, token),
      await api.post('/api/user/2fa/setup', {}, token),
      await api.post('/API/Admin/Coupons/', {}, token),
    ]) expect(r.body.code).toBe('DEMO_READ_ONLY');
    expect(await count()).toBe(before);
  });

  it('cannot download customer files, and sees contact details masked', async () => {
    expect((await api.get('/api/admin/export/customers.csv', token)).status).toBe(403);
    const person = await makeUser();
    const list = await api.get('/api/admin/customers', token);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(person.email);
    expect((await api.get('/api/user/session-check', token)).status).toBe(404);
    expect(person).toBeTruthy();
  });

  it('leaves other accounts alone', async () => {
    const admin = await makeUser('admin');
    const r = await api.put('/api/admin/settings', {}, admin.token);
    expect(r.body.code).not.toBe('DEMO_READ_ONLY');
  });

  it('stops working when demo mode is switched off', async () => {
    delete process.env.DEMO_MODE;
    expect((await api.get('/api/admin/me', token)).status).toBe(401);
    expect((await api.post('/api/user/demo-signin')).status).toBe(404);
    process.env.DEMO_MODE = 'true';
  });

  it('masks by field name and by pattern', () => {
    expect(maskPrivate({ email: 'a@b.com', contactnumber: '+15551234', cardcode: 'GC-1', note: 'mail a@b.com', total: 5, at: new Date(0) }))
      .toEqual({ email: 'hidden@demo.invalid', contactnumber: '••••••', cardcode: '••••••', note: 'mail hidden@demo.invalid', total: 5, at: '1970-01-01T00:00:00.000Z' });
  });
});
