import { beforeEach, describe, expect, it } from 'vitest';
import { redactBody } from '../middleware/adminAuth';
import { api, db, makeUser, resetData } from './helpers';

describe('admin audit log redaction', () => {
  it('blanks secret-looking fields at any depth and shortens long text', () => {
    const out = redactBody({ name: 'Ann', password: 'hunter2', nested: { api_key: 'k', ok: 1 }, list: [{ otp: '123456' }], note: 'x'.repeat(900) }) as any;
    expect(out.name).toBe('Ann');
    expect(out.password).toBe('[redacted]');
    expect(out.nested.api_key).toBe('[redacted]');
    expect(out.nested.ok).toBe(1);
    expect(out.list[0].otp).toBe('[redacted]');
    expect(out.note.length).toBeLessThan(510);
  });
});

describe('deleting an account with an emailed code (no password)', () => {
  beforeEach(resetData);

  it('rejects a wrong code, accepts the right one once', async () => {
    const u = await makeUser('customer', false);
    await db.query(`UPDATE users SET otp = $2, otp_attempts = 0 WHERE userid = $1`, [u.userid, `654321:${Date.now() + 60_000}`]);
    expect((await api.post('/api/user/delete-account', { otp: '000000' }, u.token)).status).toBe(403);
    expect((await api.post('/api/user/delete-account', { otp: '654321' }, u.token)).status).toBe(200);
    expect((await db.query(`SELECT deleted_at FROM users WHERE userid = $1`, [u.userid])).rows[0].deleted_at).not.toBeNull();
  });

  it('rejects an expired code', async () => {
    const u = await makeUser('customer', false);
    await db.query(`UPDATE users SET otp = $2 WHERE userid = $1`, [u.userid, `654321:${Date.now() - 1000}`]);
    expect((await api.post('/api/user/delete-account', { otp: '654321' }, u.token)).status).toBe(403);
  });

  it('can send the code', async () => {
    const u = await makeUser('customer', false);
    expect((await api.post('/api/user/delete-account/code', {}, u.token)).status).toBe(200);
    expect((await db.query(`SELECT otp FROM users WHERE userid = $1`, [u.userid])).rows[0].otp).toMatch(/^\d{6}:\d+$/);
  });
});

describe('quote requests', () => {
  beforeEach(resetData);
  it('links the request to the signed-in customer', async () => {
    const u = await makeUser('customer', false);
    const p = (await db.query(`SELECT productid FROM products LIMIT 1`)).rows[0];
    if (!p) return;
    await db.query(`UPDATE products SET price_on_request = true, online_store = true, archived_at = NULL WHERE productid = $1`, [p.productid]);
    const r = await api.post('/api/quotes', { productid: p.productid, email: 'q@example.com' }, u.token);
    expect(r.status).toBe(201);
    expect((await db.query(`SELECT userid FROM quotes WHERE quoteid = $1`, [r.body.quoteid])).rows[0].userid).toBe(u.userid);
  });
});
