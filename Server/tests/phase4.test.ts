import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, makeProduct, makeUser, resetData } from './helpers';
import { issueToken } from '../lib/auth';

beforeEach(async () => {
  await resetData();
});

const applySeller = async (name = 'TEST Seller Shop') => {
  const admin = await makeUser('admin', false);
  const user = await makeUser();
  const a = await api.post('/api/seller/apply', { company_name: name, accept_terms: true }, user.token);
  expect(a.status).toBe(201);
  const sellerId = a.body.seller_id as number;
  expect((await api.post(`/api/admin/sellers/${sellerId}/status`, { status: 'approved' }, admin.token)).status).toBe(200);
  return { admin, user, sellerId };
};

const anyCategory = async () => Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
const productBody = (categoryID: number) => ({
  title: `TEST Boost Product ${Date.now()}`, description: 'A thing', categoryID, price: 100, discount: 100, stock: 5,
  images: [{ link: 'https://cdn.example.com/p.png', alt: 'front' }],
});

const applyAffiliate = async (payout = 'PayPal') => {
  const user = await makeUser();
  const r = await api.post('/api/affiliate/apply', { payout_details: payout }, user.token);
  expect(r.status).toBe(201);
  return { user, affiliate: r.body.affiliate };
};

const approve = async (adminToken: string, affiliateid: number, commissionPercent?: number) => {
  const r = await api.post(`/api/admin/affiliates/${affiliateid}/decision`, {
    status: 'approved', ...(commissionPercent === undefined ? {} : { commission_percent: commissionPercent }),
  }, adminToken);
  expect(r.status).toBe(200);
};

const codOrder = async (customerToken: string, userid: number, productid: number, code?: string) => {
  const r = await api.post('/api/payment-on-delivery/create-order', {
    userid, productid, colorid: 0, sizeid: 0, quantity: 1, ...(code ? { affiliateCode: code } : {}),
  }, customerToken);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.orderid as number;
};

const deliver = async (adminToken: string, orderid: number) => {
  for (const status of ['Processing', 'Shipped', 'Delivered']) {
    expect((await api.patch(`/api/admin/orders/${orderid}/status`, { status }, adminToken)).status).toBe(200);
  }
};

describe('affiliates', () => {
  it('applies, tracks a first order, approves it on delivery and pays the commission', async () => {
    const admin = await makeUser('admin', false);
    const { user, affiliate } = await applyAffiliate();
    expect(affiliate).toMatchObject({ status: 'pending', userid: user.userid });
    expect(affiliate.code).toMatch(/^[a-z0-9]{8}$/);

    // A pending affiliate does not earn clicks or conversions yet.
    const before = await request(app).post('/api/affiliate/click').set('x-api-secret', process.env.API_SECRET as string).send({ code: affiliate.code });
    expect(before.status).toBe(204);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM affiliate_clicks WHERE affiliateid = $1`, [affiliate.affiliateid])).rows[0].n).toBe(0);

    await approve(admin.token, affiliate.affiliateid, 20);
    expect((await api.get('/api/affiliate/me', user.token)).body.affiliate.status).toBe('approved');

    const click = await request(app).post('/api/affiliate/click').set('x-api-secret', process.env.API_SECRET as string).send({ code: affiliate.code.toUpperCase() });
    expect(click.status).toBe(204);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM affiliate_clicks WHERE affiliateid = $1`, [affiliate.affiliateid])).rows[0].n).toBe(1);

    const product = await makeProduct({ price: 50, variants: false });
    const customer = await makeUser();
    const orderid = await codOrder(customer.token, customer.userid, product.productid, affiliate.code);
    const pending = (await db.query(`SELECT status, order_total, commission FROM affiliate_conversions WHERE orderid = $1`, [orderid])).rows[0];
    expect(pending).toMatchObject({ status: 'pending' });
    expect(Number(pending.order_total)).toBe(50);
    expect(Number(pending.commission)).toBe(10);

    await deliver(admin.token, orderid);
    expect((await db.query(`SELECT status FROM affiliate_conversions WHERE orderid = $1`, [orderid])).rows[0].status).toBe('approved');

    // Only a new customer's first order counts.
    const second = await codOrder(customer.token, customer.userid, product.productid, affiliate.code);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM affiliate_conversions WHERE orderid = $1`, [second])).rows[0].n).toBe(0);

    const detail = await api.get(`/api/admin/affiliates/${affiliate.affiliateid}`, admin.token);
    expect(detail.body.stats).toMatchObject({ clicks: 1, approved: 1, unpaid: 10, earned: 10 });

    const payout = await api.post(`/api/admin/affiliates/${affiliate.affiliateid}/payouts`, { method: 'PayPal', reference: 'PP-1' }, admin.token);
    expect(payout.status).toBe(201);
    expect(payout.body).toMatchObject({ amount: 10, conversions: 1 });
    expect((await db.query(`SELECT status FROM affiliate_conversions WHERE orderid = $1`, [orderid])).rows[0].status).toBe('paid');
    expect((await api.post(`/api/admin/affiliates/${affiliate.affiliateid}/payouts`, { method: 'PayPal' }, admin.token)).status).toBe(409);

    const me = await api.get('/api/affiliate/me', user.token);
    expect(me.body.stats).toMatchObject({ clicks: 1, paid: 1, earned: 10, unpaid: 0 });
  });

  it('never pays self-referrals, unknown codes or cancelled orders', async () => {
    const admin = await makeUser('admin', false);
    const { user, affiliate } = await applyAffiliate();
    await approve(admin.token, affiliate.affiliateid, 25);
    const product = await makeProduct({ price: 40, variants: false });

    // The affiliate buying through their own link.
    const own = await codOrder(user.token, user.userid, product.productid, affiliate.code);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM affiliate_conversions WHERE orderid = $1`, [own])).rows[0].n).toBe(0);

    // Unknown code: the order still works, just no conversion.
    const stranger = await makeUser();
    const unknown = await codOrder(stranger.token, stranger.userid, product.productid, 'nosuchcode');
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM affiliate_conversions WHERE orderid = $1`, [unknown])).rows[0].n).toBe(0);

    // Cancelling before delivery removes the expectation.
    const buyer = await makeUser();
    const cancelled = await codOrder(buyer.token, buyer.userid, product.productid, affiliate.code);
    expect((await db.query(`SELECT status FROM affiliate_conversions WHERE orderid = $1`, [cancelled])).rows[0].status).toBe('pending');
    expect((await api.patch(`/api/admin/orders/${cancelled}/status`, { status: 'Cancelled' }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT status FROM affiliate_conversions WHERE orderid = $1`, [cancelled])).rows[0].status).toBe('cancelled');
  });

  it('rewards both sides of a referral once and spends (then restores) store credit', async () => {
    const referrer = await makeUser();
    const code = (await api.get('/api/referral/me', referrer.token)).body.code as string;
    expect(code).toMatch(/^[a-z0-9]{8}$/);

    const email = `friend${Date.now()}@test.local`;
    const phone = `+1555${String(Date.now()).slice(-7)}`;
    const signup = await api.post('/api/user/signup/false', {
      userName: 'Referral Friend', email, password: 'Passw0rd!Pass', mobile_number: phone, dob: '1990-01-01', referralCode: code,
    });
    expect(signup.status).toBe(200);
    const friend = (await db.query(`SELECT userid FROM users WHERE email = $1`, [email])).rows[0];
    expect(friend).toBeTruthy();
    await db.query(`UPDATE users SET email_verified_at = now(), signup_unconfirmed = false WHERE userid = $1`, [friend.userid]);
    await db.query(
      `INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, city, state, country, postalcode, is_default)
       VALUES ($1,'Home','Friend','1234567890','2 Test St','Testville','TS','US','12345',true)`, [friend.userid]);
    const friendToken = await issueToken(friend.userid, '1h');

    expect((await db.query(`SELECT status FROM referrals WHERE referred_userid = $1`, [friend.userid])).rows[0].status).toBe('pending');
    const admin = await makeUser('admin', false);
    const product = await makeProduct({ price: 50, variants: false });
    const first = await api.post('/api/payment-on-delivery/create-order', { userid: friend.userid, productid: product.productid, colorid: 0, sizeid: 0, quantity: 1 }, friendToken);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    await deliver(admin.token, first.body.orderid);

    expect((await db.query(`SELECT status FROM referrals WHERE referred_userid = $1`, [friend.userid])).rows[0].status).toBe('rewarded');
    expect((await api.get('/api/referral/me', referrer.token)).body.balance).toBe(10);
    expect((await api.get('/api/referral/me', friendToken)).body.balance).toBe(5);

    // The second order spends the credit automatically, up to the store's limit.
    const quote = await api.post('/api/checkout/quote', { userid: friend.userid, productid: product.productid, colorid: 0, sizeid: 0, quantity: 1, method: 'cod' }, friendToken);
    expect(quote.status).toBe(200);
    expect(quote.body.pricing.storeCredit).toBe(5);
    const second = await api.post('/api/payment-on-delivery/create-order', { userid: friend.userid, productid: product.productid, colorid: 0, sizeid: 0, quantity: 1 }, friendToken);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(Number((await db.query(`SELECT credit_amount FROM orders WHERE orderid = $1`, [second.body.orderid])).rows[0].credit_amount)).toBe(5);
    expect((await api.get('/api/referral/me', friendToken)).body.balance).toBe(0);

    // Cancelling gives the credit back, once.
    expect((await api.patch(`/api/admin/orders/${second.body.orderid}/status`, { status: 'Cancelled' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/referral/me', friendToken)).body.balance).toBe(5);
    // A second cancellation attempt is refused and cannot mint extra credit.
    expect((await api.patch(`/api/admin/orders/${second.body.orderid}/status`, { status: 'Cancelled' }, admin.token)).status).toBe(409);
    expect((await api.get('/api/referral/me', friendToken)).body.balance).toBe(5);
  });

  it('earns loyalty points on delivery, spends them automatically, and restores them on cancel', async () => {
    const admin = await makeUser('admin', false);
    const buyer = await makeUser();
    const product = await makeProduct({ price: 50, variants: false });
    const settings = await api.put('/api/admin/loyalty', {
      spend_per_point: 0.1, point_value: 0.01, min_redeem: 100, expiry_days: 365,
      silver_from: 500, gold_from: 2000, platinum_from: 5000,
    }, admin.token);
    expect(settings.status).toBe(200);

    const first = await codOrder(buyer.token, buyer.userid, product.productid);
    await deliver(admin.token, first);
    const me = await api.get('/api/loyalty/me', buyer.token);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ balance: 500, lifetime: 500, tier: { name: 'Silver' } });
    expect(me.body.value).toBe(5);

    const quote = await api.post('/api/checkout/quote', { userid: buyer.userid, productid: product.productid, colorid: 0, sizeid: 0, quantity: 1, method: 'cod' }, buyer.token);
    expect(quote.status).toBe(200);
    expect(quote.body.pricing.pointsDiscount).toBe(5);
    expect(quote.body.loyalty).toMatchObject({ pointsUsed: 500, discount: 5 });

    const second = await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, productid: product.productid, colorid: 0, sizeid: 0, quantity: 1 }, buyer.token);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(Number((await db.query(`SELECT points_used, points_discount FROM orders WHERE orderid = $1`, [second.body.orderid])).rows[0].points_used)).toBe(500);
    expect((await api.get('/api/loyalty/me', buyer.token)).body.balance).toBe(0);

    expect((await api.patch(`/api/admin/orders/${second.body.orderid}/status`, { status: 'Cancelled' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/loyalty/me', buyer.token)).body.balance).toBe(500);
  });

  it('lets a seller boost a product, tracks events and ranks it on the home page', async () => {
    const { admin, sellerId, user: seller } = await applySeller('TEST Boost Shop');
    const cat = await anyCategory();
    const product = await api.post('/api/admin/products', productBody(cat), admin.token);
    await api.patch(`/api/admin/products/${product.body.productid}/details`, { sellerID: sellerId, finalSale: true }, admin.token);

    // Give the shop available earnings first: a delivered order.
    const customer = await makeUser();
    const order = await codOrder(customer.token, customer.userid, product.body.productid);
    await deliver(admin.token, order);
    expect((await api.get('/api/seller/boosts', seller.token)).body.available).toBeGreaterThan(10);

    const created = await api.post('/api/seller/boosts', { productid: product.body.productid, daily_rate: 2, days: 7 }, seller.token);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ charged: 14 });
    const campaignid = created.body.campaign.campaignid;
    expect((await db.query(`SELECT amount FROM boost_charges WHERE campaignid = $1`, [campaignid])).rows[0].amount).toBe('14.00');

    const event = await request(app).post(`/api/boost/${campaignid}/event`).set('x-api-secret', process.env.API_SECRET as string).send({ kind: 'impression' });
    expect(event.status).toBe(204);
    await new Promise(r => setTimeout(r, 20));
    const list = await api.get('/api/seller/boosts', seller.token);
    expect(list.body.campaigns.find((c: any) => c.campaignid === campaignid)).toMatchObject({ impressions: 1, clicks: 0, status: 'active' });

    const home = await api.get('/api/home/products');
    expect(home.body.data[0]).toMatchObject({ productid: product.body.productid, boosted: true });
    expect((await api.delete(`/api/seller/boosts/${campaignid}`, {}, seller.token)).status).toBe(200);
  });

  it('shows only active, in-window campaign banners', async () => {
    const admin = await makeUser('admin', false);
    const now = new Date();
    const created = await api.post('/api/admin/campaigns', {
      title: 'TEST Banner', body: 'Today only', link_url: '/deals', placement: 'home_top', priority: 5, active: true,
      starts_at: new Date(now.getTime() - 60_000).toISOString(), ends_at: new Date(now.getTime() + 3600_000).toISOString(),
    }, admin.token);
    expect(created.status).toBe(201);
    const publicList = await api.get('/api/campaigns?placement=home_top');
    expect(publicList.body.campaigns.map((c: any) => c.title)).toContain('TEST Banner');

    const future = await api.post('/api/admin/campaigns', {
      title: 'TEST Future Banner', placement: 'home_top', active: true,
      starts_at: new Date(now.getTime() + 86_400_000).toISOString(),
    }, admin.token);
    expect(future.status).toBe(201);
    expect((await api.get('/api/campaigns?placement=home_top')).body.campaigns.map((c: any) => c.title)).not.toContain('TEST Future Banner');

    expect((await api.delete(`/api/admin/campaigns/${created.body.campaign.bannerid}`, {}, admin.token)).status).toBe(200);
  });

  it('requires an account, refuses duplicate applications and is invisible to non-affiliates', async () => {
    expect((await api.get('/api/affiliate/me')).status).toBe(401);
    const user = await makeUser();
    expect((await api.get('/api/affiliate/me', user.token)).body.affiliate).toBeNull();
    const first = await api.post('/api/affiliate/apply', {}, user.token);
    expect(first.status).toBe(201);
    expect((await api.post('/api/affiliate/apply', {}, user.token)).status).toBe(409);
    expect((await api.get('/api/affiliate/stats', user.token)).status).toBe(200);

    // A rejected applicant may try again.
    const admin = await makeUser('admin', false);
    await api.post(`/api/admin/affiliates/${first.body.affiliate.affiliateid}/decision`, { status: 'rejected', note: 'Try later' }, admin.token);
    const again = await api.post('/api/affiliate/apply', { payout_details: 'Bank' }, user.token);
    expect(again.status).toBe(201);
    expect(again.body.affiliate).toMatchObject({ status: 'pending', payout_details: 'Bank' });
  });
});
