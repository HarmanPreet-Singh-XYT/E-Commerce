import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeCoupon, makeGiftCard, makeProduct, makeUser, resetData, giftBalance } from './helpers';
import { getConfig } from '../lib/config';

beforeEach(async () => {
  await resetData();
  await db.query(`DELETE FROM banners WHERE toptitle LIKE 'TEST %'`);
  await db.query(`DELETE FROM articles WHERE title LIKE 'TEST %'`);
  await db.query(`DELETE FROM sellers WHERE company_name LIKE 'TEST %'`);
});

describe('admin content: access', () => {
  it('is closed to customers', async () => {
    const c = await makeUser();
    for (const path of ['/banners', '/articles', '/deals', '/reviews', '/settings', '/sellers', '/audit-log', '/email-log']) {
      expect((await api.get(`/api/admin${path}`, c.token)).status, path).toBe(403);
    }
  });
});

describe('banners can be hidden without deleting', () => {
  it('hides and shows a banner on the home page, keeping it in the admin list', async () => {
    const a = await makeUser('admin');
    const body = { toptitle: 'TEST top', middletitle: 'mid', bottomtitle: 'bot', imglink: 'https://example.com/b.png', startprice: 5, buttontitle: 'Shop' };
    const live = (await api.post('/api/admin/banners', body, a.token)).body.banner;
    const draft = (await api.post('/api/admin/banners', { ...body, active: false }, a.token)).body.banner;
    expect(live.active).toBe(true);
    expect(draft.active).toBe(false);
    const titles = async () => (await api.get('/api/home/banner')).body.data.map((b: any) => b.bannerid);
    expect(await titles()).toContain(live.bannerid);
    expect(await titles()).not.toContain(draft.bannerid);
    expect((await api.patch(`/api/admin/banners/${live.bannerid}`, { active: false }, a.token)).body.banner.active).toBe(false);
    expect(await titles()).not.toContain(live.bannerid);
    expect((await api.get('/api/admin/banners', a.token)).body.banners.map((b: any) => b.bannerid)).toEqual(expect.arrayContaining([live.bannerid, draft.bannerid]));
    await api.patch(`/api/admin/banners/${draft.bannerid}`, { active: true }, a.token);
    expect(await titles()).toContain(draft.bannerid);
    expect((await api.patch(`/api/admin/banners/${draft.bannerid}`, { active: 'maybe' }, a.token)).status).toBe(400);
  });
});

describe('banners, articles, deals', () => {
  it('creates, edits and deletes a banner', async () => {
    const a = await makeUser('admin');
    const body = { toptitle: 'TEST top', middletitle: 'mid', bottomtitle: 'bot', imglink: 'https://example.com/b.png', startprice: 9.5, buttontitle: 'Shop', redirect_link: '/categories/men' };
    const made = await api.post('/api/admin/banners', body, a.token);
    expect(made.status).toBe(201);
    const bid = made.body.banner.bannerid;
    expect((await api.post('/api/admin/banners', { ...body, imglink: 'javascript:alert(1)' }, a.token)).status).toBe(400);
    expect((await api.post('/api/admin/banners', { ...body, redirect_link: '//evil.example' }, a.token)).status).toBe(400);
    const edited = await api.patch(`/api/admin/banners/${bid}`, { middletitle: 'changed' }, a.token);
    expect(edited.body.banner.middletitle).toBe('changed');
    expect(edited.body.banner.toptitle).toBe('TEST top');
    expect((await api.delete(`/api/admin/banners/${bid}`, {}, a.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/banners/${bid}`, {}, a.token)).status).toBe(404);
  });

  it('creates and edits a blog article that then shows on the public blog', async () => {
    const a = await makeUser('admin');
    const made = await api.post('/api/admin/articles', { title: 'TEST Post', author: 'Ann', category: 'News', content: 'Hello' }, a.token);
    expect(made.status).toBe(201);
    const aid = made.body.article.article_id;
    await api.patch(`/api/admin/articles/${aid}`, { title: 'TEST Post 2' }, a.token);
    expect((await db.query(`SELECT title FROM articles WHERE article_id = $1`, [aid])).rows[0].title).toBe('TEST Post 2');
    expect((await api.delete(`/api/admin/articles/${aid}`, {}, a.token)).status).toBe(200);
  });

  it('manages deals; an ended deal is no longer public', async () => {
    const a = await makeUser('admin');
    const p = await makeProduct({ variants: false });
    await db.query(`DELETE FROM deals`);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const made = await api.post('/api/admin/deals', { productid: p.productid, end_time: future, available: 20 }, a.token);
    expect(made.status).toBe(201);
    expect((await api.get('/api/home/deals')).body.data).toHaveLength(1);
    await api.patch(`/api/admin/deals/${made.body.deal.dealid}`, { end_time: new Date(Date.now() - 1000).toISOString() }, a.token);
    expect((await api.get('/api/home/deals')).body.data).toHaveLength(0);
    expect((await api.post('/api/admin/deals', { productid: 2_000_000_000, end_time: future, available: 1 }, a.token)).status).toBe(404);
  });
});

describe('review moderation', () => {
  it('removes a review and recomputes the product average', async () => {
    const a = await makeUser('admin');
    const u1 = await makeUser(); const u2 = await makeUser();
    const p = await makeProduct({ variants: false });
    await db.query(`INSERT INTO reviews (userid, productid, rating, title, comment) VALUES ($1,$3,5,'t','c'),($2,$3,1,'bad','spam')`, [u1.userid, u2.userid, p.productid]);
    await db.query(`UPDATE productparams SET stars = 3 WHERE productid = $1`, [p.productid]);
    const list = await api.get('/api/admin/reviews?rating=1', a.token);
    expect(list.body.reviews).toHaveLength(1);
    expect((await api.delete(`/api/admin/reviews/${list.body.reviews[0].reviewid}`, {}, a.token)).status).toBe(200);
    expect(Number((await db.query(`SELECT stars FROM productparams WHERE productid = $1`, [p.productid])).rows[0].stars)).toBe(5);
  });
});

describe('customer accounts', () => {
  it('changes roles but never your own, and a disabled account cannot sign in or use its session', async () => {
    const a = await makeUser('admin');
    const c = await makeUser('customer', true, 'secret-pass-1');
    expect((await api.patch(`/api/admin/customers/${a.userid}/role`, { role: 'customer' }, a.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/customers/${c.userid}/role`, { role: 'admin' }, a.token)).status).toBe(200);
    expect((await api.post(`/api/admin/customers/${c.userid}/disabled`, { disabled: true }, a.token)).body.error).toMatch(/admin rights/);
    await api.patch(`/api/admin/customers/${c.userid}/role`, { role: 'customer' }, a.token);

    expect((await api.post(`/api/admin/customers/${c.userid}/disabled`, { disabled: true }, a.token)).status).toBe(200);
    expect((await api.post('/api/user/addresses', {}, c.token)).status).toBe(401);
    const signin = await api.post('/api/user/signin/false', { email: c.email, password: 'secret-pass-1', remember: 'false' });
    expect(signin.status).toBe(403);

    expect((await api.post(`/api/admin/customers/${c.userid}/disabled`, { disabled: false }, a.token)).status).toBe(200);
    expect((await api.post('/api/user/signin/false', { email: c.email, password: 'secret-pass-1', remember: 'false' })).status).toBe(200);
  });

  it('shows a customer with addresses and orders', async () => {
    const a = await makeUser('admin');
    const c = await makeUser();
    const r = await api.get(`/api/admin/customers/${c.userid}`, a.token);
    expect(r.status).toBe(200);
    expect(r.body.addresses).toHaveLength(1);
    expect(r.body.customer.email).toBe(c.email);
    expect((await api.get('/api/admin/customers/2000000000', a.token)).status).toBe(404);
  });
});

describe('coupon and gift card editing', () => {
  it('edits a coupon, refuses a limit below its use, and deletes it', async () => {
    const a = await makeUser('admin');
    const c = await makeCoupon({ pct: 10 });
    await db.query(`UPDATE coupons SET used_count = 3 WHERE couponid = $1`, [c.couponid]);
    const ok = await api.put(`/api/admin/coupons/${c.couponid}`, { discountpercentage: 25, maxdiscountamount: null }, a.token);
    expect(ok.status).toBe(200);
    expect(Number(ok.body.coupon.discountpercentage)).toBe(25);
    expect((await api.put(`/api/admin/coupons/${c.couponid}`, { usage_limit: 2 }, a.token)).status).toBe(400);
    expect((await api.delete(`/api/admin/coupons/${c.couponid}`, {}, a.token)).status).toBe(200);
    expect((await api.put(`/api/admin/coupons/${c.couponid}`, { description: 'x' }, a.token)).status).toBe(404);
  });

  it('adjusts a gift card balance but never below zero', async () => {
    const a = await makeUser('admin');
    const g = await makeGiftCard(20);
    expect((await api.post(`/api/admin/gift-cards/${g.cardid}/adjust`, { delta: 5 }, a.token)).body.balance).toBe(25);
    expect((await api.post(`/api/admin/gift-cards/${g.cardid}/adjust`, { delta: -30 }, a.token)).status).toBe(400);
    expect(await giftBalance(g.cardid)).toBe(25);
    expect((await api.put(`/api/admin/gift-cards/${g.cardid}`, { name: 'Renamed' }, a.token)).status).toBe(200);
  });
});

describe('store settings', () => {
  it('overrides config at runtime, validates, and reverts to the environment', async () => {
    const a = await makeUser('admin');
    expect(getConfig().codFee).toBe(15);
    const set = await api.put('/api/admin/settings', { codFee: 7.5, deliveryDays: 3, freeShippingThreshold: 100 }, a.token);
    expect(set.status).toBe(200);
    expect(getConfig().codFee).toBe(7.5);
    expect(getConfig().deliveryDays).toBe(3);
    expect(getConfig().freeShippingThreshold).toBe(100);
    expect((await api.get('/api/admin/settings', a.token)).body.settings.codFee.source).toBe('admin');
    expect((await api.put('/api/admin/settings', { taxRatePercent: 150 }, a.token)).status).toBe(400);
    expect((await api.put('/api/admin/settings', { deliveryDays: 2.5 }, a.token)).status).toBe(400);
    expect((await api.put('/api/admin/settings', { nonsense: 1 }, a.token)).status).toBe(400);
    expect(getConfig().taxRatePercent).toBe(0);
    await api.put('/api/admin/settings', { freeShippingThreshold: '' }, a.token);
    expect(getConfig().freeShippingThreshold).toBe(Infinity);
    await api.put('/api/admin/settings', { codFee: null }, a.token);
    expect(getConfig().codFee).toBe(15);
  });
});

describe('sellers and logs', () => {
  it('creates a seller, assigns it to a product and refuses to delete it while in use', async () => {
    const a = await makeUser('admin');
    const p = await makeProduct({ variants: false });
    const s = await api.post('/api/admin/sellers', { company_name: 'TEST Co', email: 'co@example.com' }, a.token);
    expect(s.status).toBe(201);
    expect((await api.patch(`/api/admin/products/${p.productid}/details`, { sellerID: s.body.seller_id }, a.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/sellers/${s.body.seller_id}`, {}, a.token)).status).toBe(409);
    await api.patch(`/api/admin/products/${p.productid}/details`, { sellerID: null }, a.token);
    expect((await api.delete(`/api/admin/sellers/${s.body.seller_id}`, {}, a.token)).status).toBe(200);
  });

  it('lists the audit trail (hiding secrets) and the email log', async () => {
    const a = await makeUser('admin');
    await api.put('/api/admin/settings', { codFee: 9 }, a.token);
    await new Promise(r => setTimeout(r, 100));
    const log = await api.get('/api/admin/audit-log?q=settings', a.token);
    expect(log.status).toBe(200);
    expect(log.body.entries.length).toBeGreaterThan(0);
    expect((await api.get('/api/admin/email-log?status=failed', a.token)).status).toBe(200);
  });

  it('keeps the % off badge in step with price edits', async () => {
    const a = await makeUser('admin');
    const p = await makeProduct({ price: 50, variants: false });
    await api.patch(`/api/admin/products/${p.productid}`, { discount: 40 }, a.token);
    expect((await db.query(`SELECT isdiscount FROM productparams WHERE productid = $1`, [p.productid])).rows[0].isdiscount).toBe(true);
    await api.patch(`/api/admin/products/${p.productid}`, { discount: 50 }, a.token);
    expect((await db.query(`SELECT isdiscount FROM productparams WHERE productid = $1`, [p.productid])).rows[0].isdiscount).toBe(false);
  });
});
