import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, emailsSent, flushEmails, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder } from '../lib/orders';

beforeEach(resetData);

const makeSeller = async (name = 'TEST Shop') => {
  const admin = await makeUser('admin');
  const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: name }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { admin, user, sellerId: a.body.seller_id as number };
};

describe('customer and seller conversations', () => {
  it('runs a full exchange with unread counts on each side', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const p = await makeProduct({ sellerId: s.sellerId });
    const start = await api.post('/api/messages', { seller_id: s.sellerId, productid: p.productid, subject: 'Is it waterproof?', body: 'Can I wear it in the rain?' }, buyer.token);
    expect(start.status).toBe(201);
    const id = start.body.conversationid;

    let list = await api.get('/api/seller/conversations', s.user.token);
    expect(list.body.unread).toBe(1);
    expect(list.body.conversations[0]).toMatchObject({ subject: 'Is it waterproof?', product_title: expect.stringContaining('TEST Product'), customer_name: expect.any(String) });

    const open = await api.get(`/api/seller/conversations/${id}`, s.user.token);
    expect(open.body.messages).toHaveLength(1);
    expect((await api.get('/api/seller/conversations', s.user.token)).body.unread).toBe(0);

    expect((await api.post(`/api/seller/conversations/${id}/reply`, { body: 'Yes, fully.' }, s.user.token)).status).toBe(201);
    expect((await api.get('/api/messages', buyer.token)).body.unread).toBe(1);
    const thread = await api.get(`/api/messages/${id}`, buyer.token);
    expect(thread.body.messages.map((m: any) => m.sender)).toEqual(['customer', 'seller']);
    expect((await api.get('/api/messages', buyer.token)).body.unread).toBe(0);

    await flushEmails();
    expect((await emailsSent()).filter(e => e.template === 'conversation_message')).toHaveLength(2);
  });

  it('keeps conversations private to their two sides', async () => {
    const s = await makeSeller('TEST A'); const other = await makeSeller('TEST B');
    const buyer = await makeUser(); const stranger = await makeUser();
    const id = (await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Hello', body: 'Hi there' }, buyer.token)).body.conversationid;
    expect((await api.get(`/api/messages/${id}`, stranger.token)).status).toBe(404);
    expect((await api.post(`/api/messages/${id}/reply`, { body: 'hijack' }, stranger.token)).status).toBe(404);
    expect((await api.get(`/api/seller/conversations/${id}`, other.user.token)).status).toBe(404);
    expect((await api.post(`/api/seller/conversations/${id}/reply`, { body: 'hijack' }, other.user.token)).status).toBe(404);
    expect((await api.get('/api/messages', stranger.token)).body.conversations).toHaveLength(0);
    expect((await api.get('/api/messages')).status).toBe(401);
  });

  it('checks what the message is about', async () => {
    const s = await makeSeller('TEST A'); const other = await makeSeller('TEST B');
    const buyer = await makeUser();
    const theirs = await makeProduct({ sellerId: other.sellerId });
    const mine = await makeProduct({ sellerId: s.sellerId });
    const msg = { seller_id: s.sellerId, subject: 'Question', body: 'Hello' };
    expect((await api.post('/api/messages', { ...msg, productid: theirs.productid }, buyer.token)).status).toBe(404);
    expect((await api.post('/api/messages', { ...msg, orderid: 999999 }, buyer.token)).status).toBe(404);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: mine.productid, colorid: mine.colorid, sizeid: mine.sizeid, quantity: 1 }] });
    expect((await api.post('/api/messages', { ...msg, orderid }, buyer.token)).status).toBe(201);
    expect((await api.post('/api/messages', { ...msg, seller_id: other.sellerId, orderid }, buyer.token)).status).toBe(404); // nothing from that seller in the order
    expect((await api.post('/api/messages', { ...msg, seller_id: 999999 }, buyer.token)).status).toBe(404);
    expect((await api.post('/api/messages', { ...msg, body: '' }, buyer.token)).status).toBe(400);
    expect((await api.post('/api/messages', { ...msg, body: 'x'.repeat(2001) }, buyer.token)).status).toBe(400);
    expect((await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Mine', body: 'Hello' }, s.user.token)).status).toBe(400); // own store
  });

  it('needs a confirmed email and an approved seller', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    await db.query(`UPDATE users SET email_verified_at = NULL WHERE userid = $1`, [buyer.userid]);
    expect((await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Hello', body: 'Hi' }, buyer.token)).status).toBe(403);
    await db.query(`UPDATE users SET email_verified_at = now() WHERE userid = $1`, [buyer.userid]);
    await db.query(`UPDATE sellers SET status = 'suspended' WHERE seller_id = $1`, [s.sellerId]);
    expect((await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Hello', body: 'Hi' }, buyer.token)).status).toBe(404);
  });

  it('lets a seller close a conversation and reopen it; closed ones refuse customer replies', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const id = (await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Hello', body: 'Hi' }, buyer.token)).body.conversationid;
    expect((await api.post(`/api/seller/conversations/${id}/close`, {}, s.user.token)).status).toBe(200);
    expect((await api.post(`/api/messages/${id}/reply`, { body: 'More' }, buyer.token)).status).toBe(409);
    expect((await api.post(`/api/seller/conversations/${id}/close`, { closed: false }, s.user.token)).status).toBe(200);
    expect((await api.post(`/api/messages/${id}/reply`, { body: 'More' }, buyer.token)).status).toBe(201);
  });

  it('gives admins sight of every conversation and a way to step in', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const id = (await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Dispute', body: 'Never arrived' }, buyer.token)).body.conversationid;
    expect((await api.get('/api/admin/conversations', buyer.token)).status).toBe(403);
    const list = await api.get('/api/admin/conversations', s.admin.token);
    expect(list.body.conversations.map((c: any) => c.conversationid)).toContain(id);
    expect((await api.post(`/api/admin/conversations/${id}/reply`, { body: 'We are looking into it.' }, s.admin.token)).status).toBe(201);
    const thread = await api.get(`/api/messages/${id}`, buyer.token);
    expect(thread.body.messages.map((m: any) => m.sender)).toEqual(['customer', 'admin']);
    expect((await api.post(`/api/admin/conversations/${id}/close`, {}, s.admin.token)).status).toBe(200);
    expect((await api.get('/api/admin/conversations?closed=true', s.admin.token)).body.conversations).toHaveLength(1);
  });

  it('stops a suspended seller from answering but lets them read', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const id = (await api.post('/api/messages', { seller_id: s.sellerId, subject: 'Hello', body: 'Hi' }, buyer.token)).body.conversationid;
    await db.query(`UPDATE sellers SET status = 'suspended' WHERE seller_id = $1`, [s.sellerId]);
    expect((await api.get(`/api/seller/conversations/${id}`, s.user.token)).status).toBe(200);
    expect((await api.post(`/api/seller/conversations/${id}/reply`, { body: 'Hi' }, s.user.token)).status).toBe(403);
  });
});

describe('seller storefront details', () => {
  it('saves, shows and clears the storefront fields, and refuses bad images', async () => {
    const s = await makeSeller();
    const save = (b: object) => api.patch('/api/seller/me', b, s.user.token);
    expect((await save({ tagline: 'Handmade in Lisbon', shipping_policy: 'Ships in 2 days', return_policy: '30 days', banner_url: 'https://example.com/b.png', profile_image_url: '/uploads/' + 'a'.repeat(32) + '.webp' })).status).toBe(200);
    const pub = await api.get(`/api/sellers/${s.sellerId}`);
    expect(pub.body.seller).toMatchObject({ tagline: 'Handmade in Lisbon', shipping_policy: 'Ships in 2 days', return_policy: '30 days', banner_url: 'https://example.com/b.png' });
    expect((await save({ banner_url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await save({ tagline: 'x'.repeat(161) })).status).toBe(400);
    expect((await save({ company_name: 'TEST Renamed' })).status).toBe(200); // other fields untouched
    expect((await api.get(`/api/sellers/${s.sellerId}`)).body.seller.tagline).toBe('Handmade in Lisbon');
    expect((await save({ tagline: '', banner_url: '' })).status).toBe(200);
    const after = (await api.get(`/api/sellers/${s.sellerId}`)).body.seller;
    expect(after.tagline).toBeNull(); expect(after.banner_url).toBeNull();
  });
});

describe('seller profile with blank optional fields', () => {
  it('saves when phone and website are left empty (as the form sends them)', async () => {
    const s = await makeSeller();
    const r = await api.patch('/api/seller/me', { company_name: 'TEST Blank Fields', business_description: '', phone_number: '', store_url: '', payout_details: '', tagline: 'Hi' }, s.user.token);
    expect(r.status).toBe(200);
    expect((await api.get('/api/seller/me', s.user.token)).body.seller).toMatchObject({ company_name: 'TEST Blank Fields', tagline: 'Hi' });
  });
});
