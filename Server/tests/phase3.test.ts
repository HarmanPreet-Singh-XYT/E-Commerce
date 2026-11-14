import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, emailsSent, makeProduct, makeUser, resetData } from './helpers';
import { fakeStripe, signedEvent, store } from './fakeStripe';

beforeEach(async () => {
  await resetData();
  await db.query(`DELETE FROM settlement_runs`);
  await db.query(`DELETE FROM onboarding_steps WHERE title LIKE 'TEST %'`);
  await db.query(`DELETE FROM vendor_plans WHERE name LIKE 'TEST %'`);
  await db.query(`DELETE FROM staff_members WHERE userid IN (SELECT userid FROM users WHERE email LIKE 'staff%@test.local')`);
  await db.query(`UPDATE users SET role = 'customer' WHERE email LIKE 'staff%@test.local'`);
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
const productBody = (categoryID: number) => ({
  title: `TEST Plan Product ${Date.now()}`, description: 'A thing', categoryID, price: 100, discount: 100, stock: 5,
  images: [{ link: 'https://cdn.example.com/p.png', alt: 'front' }],
});
const anyCategory = async () => (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid as number;

describe('vendor plans', () => {
  it('assigns a plan, shows usage, and exposes it to the seller', async () => {
    const { admin, sellerId, user } = await applySeller();
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Starter', monthlyFee: 20, commissionPercent: 7, productLimit: 5, trialDays: 14 }, admin.token);
    expect(plan.status).toBe(201);
    const planid = plan.body.plan.planid;

    expect((await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid }, admin.token)).status).toBe(200);
    const sellerView = await api.get('/api/seller/plan', user.token);
    expect(sellerView.status).toBe(200);
    expect(sellerView.body.plan).toMatchObject({ planid, name: 'TEST Starter', productLimit: 5, commissionPercent: 7 });
    expect(sellerView.body.plans.length).toBeGreaterThan(0);

    const cat = await anyCategory();
    const created = await api.post('/api/admin/products', productBody(cat), admin.token);
    expect(created.status).toBe(201);
    expect((await api.patch(`/api/admin/products/${created.body.productid}/details`, { sellerID: sellerId }, admin.token)).status).toBe(200);

    expect((await api.get('/api/admin/vendor-plans', admin.token)).body.plans.find((p: any) => p.planid === planid)).toMatchObject({ name: 'TEST Starter', sellers: 1, product_limit: 5 });
    expect((await api.get('/api/admin/vendor-subscriptions', admin.token)).body.sellers.find((s: any) => s.seller_id === sellerId)).toMatchObject({ plan: 'TEST Starter', products: 1 });
  });

  it('uses the plan commission rate on new orders', async () => {
    const { admin, sellerId } = await applySeller('TEST Commission Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Low Commission', commissionPercent: 7 }, admin.token);
    await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid }, admin.token);
    const cat = await anyCategory();
    const created = await api.post('/api/admin/products', { ...productBody(cat), price: 100, discount: 100 }, admin.token);
    await api.patch(`/api/admin/products/${created.body.productid}/details`, { sellerID: sellerId }, admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: created.body.productid, colorid: 0, sizeid: 0, quantity: 1 });
    expect(order.status).toBe(200);
    const item = (await db.query(`SELECT commission_percent, seller_earning FROM orderitems WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(item.commission_percent)).toBe(7);
    expect(Number(item.seller_earning)).toBe(93);
  });

  it('rejects deleting a plan that sellers are on', async () => {
    const { admin, sellerId } = await applySeller('TEST Delete Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Busy Plan', productLimit: 5 }, admin.token);
    await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid }, admin.token);
    expect((await api.delete(`/api/admin/vendor-plans/${plan.body.plan.planid}`, {}, admin.token)).status).toBe(409);
    expect((await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: null }, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/vendor-plans/${plan.body.plan.planid}`, {}, admin.token)).status).toBe(200);
  });

  it('caps the products a seller can list through their own dashboard', async () => {
    const { sellerId, user } = await applySeller('TEST Cap Shop');
    const admin = await makeUser('admin', false);
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST One Product', productLimit: 1 }, admin.token);
    expect((await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid }, admin.token)).status).toBe(200);
    const cat = await anyCategory();
    const first = await api.post('/api/seller/products', productBody(cat), user.token);
    expect(first.status).toBe(201);
    const second = await api.post('/api/seller/products', productBody(cat), user.token);
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/plan allows 1/i);
  });
});

describe('seller onboarding builder', () => {
  it('publishes steps and requires their answers when applying', async () => {
    const admin = await makeUser('admin', false);
    const step = await api.post('/api/admin/onboarding-steps', {
      title: 'TEST Business details', required: true, sortOrder: 1,
      fields: [{ key: 'tax_id', label: 'Tax ID', type: 'text', required: true }, { key: 'about', label: 'About', type: 'textarea', required: false }],
    }, admin.token);
    expect(step.status).toBe(201);
    expect((await api.get('/api/onboarding/steps')).body.steps.some((s: any) => s.title === 'TEST Business details')).toBe(true);

    const user = await makeUser();
    const missing = await api.post('/api/seller/apply', { company_name: 'TEST Needs Answers', accept_terms: true }, user.token);
    expect(missing.status).toBe(400);
    expect(missing.body.fields).toContain('tax_id');

    const applied = await api.post('/api/seller/apply', { company_name: 'TEST Has Answers', accept_terms: true, answers: { tax_id: 'DE123', about: 'Hello' } }, user.token);
    expect(applied.status).toBe(201);
    const stored = (await db.query(`SELECT answers FROM seller_application_answers WHERE seller_id = $1`, [applied.body.seller_id])).rows[0];
    expect(stored.answers).toMatchObject({ tax_id: 'DE123', about: 'Hello' });

    // The admin can read the answers back on the seller page.
    const detail = await api.get(`/api/admin/sellers/${applied.body.seller_id}`, admin.token);
    expect(detail.status).toBe(200);
    expect(detail.body.onboarding).toMatchObject({ tax_id: 'DE123', about: 'Hello' });

    const bad = await api.post('/api/admin/onboarding-steps', { title: 'TEST Bad', fields: [{ key: 'x', label: 'X', type: 'nope' }] }, admin.token);
    expect(bad.status).toBe(400);
    // Two fields cannot share a key.
    expect((await api.post('/api/admin/onboarding-steps', { title: 'TEST Dup', fields: [{ key: 'x', label: 'X', type: 'text' }, { key: 'x', label: 'X2', type: 'text' }] }, admin.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/onboarding-steps/${step.body.step.stepid}`, { active: false }, admin.token)).status).toBe(200);
  });

  it('accepts a file answer only from this store\'s upload endpoint', async () => {
    const admin = await makeUser('admin', false);
    const step = await api.post('/api/admin/onboarding-steps', {
      title: 'TEST Document step', fields: [{ key: 'tax_doc', label: 'Tax document', type: 'file', required: true }],
    }, admin.token);
    expect(step.status).toBe(201);

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const outsider = await makeUser();
    const uploaded = await request(app).post('/api/seller/apply/upload')
      .set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', outsider.token)
      .set('Content-Type', 'image/png').send(png);
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.webp$/);

    const bad = await api.post('/api/seller/apply', {
      company_name: 'TEST File Applicant', accept_terms: true, answers: { tax_doc: 'https://evil.example.com/x.png' },
    }, outsider.token);
    expect(bad.status).toBe(400);
    expect(bad.body.fields).toContain('tax_doc');

    const ok = await api.post('/api/seller/apply', {
      company_name: 'TEST File Applicant', accept_terms: true, answers: { tax_doc: uploaded.body.url },
    }, outsider.token);
    expect(ok.status).toBe(201);
    const saved = (await db.query(`SELECT answers FROM seller_application_answers WHERE seller_id = $1`, [ok.body.seller_id])).rows[0];
    expect(saved.answers.tax_doc).toBe(uploaded.body.url);

    const notAnImage = await request(app).post('/api/seller/apply/upload')
      .set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', outsider.token)
      .set('Content-Type', 'image/png').send(Buffer.from('not an image'));
    expect(notAnImage.status).toBe(415);
  });
});

describe('seller capabilities and access requests', () => {
  it('pauses a capability, records a request, and approves it', async () => {
    const { admin, sellerId, user } = await applySeller('TEST Capability Shop');
    expect((await api.patch(`/api/admin/sellers/${sellerId}/capabilities`, { capability: 'discounts', enabled: false }, admin.token)).status).toBe(200);
    expect((await api.get('/api/seller/capabilities', user.token)).body.capabilities.find((c: any) => c.capability === 'discounts')).toMatchObject({ enabled: false });
    expect((await api.get('/api/seller/coupons', user.token)).status).toBe(403);

    const req = await api.post('/api/seller/access-requests', { capability: 'discounts', reason: 'Need coupons' }, user.token);
    expect(req.status).toBe(201);
    expect((await api.post('/api/seller/access-requests', { capability: 'discounts' }, user.token)).status).toBe(409);
    const list = await api.get('/api/admin/access-requests?status=pending', admin.token);
    expect(list.body.requests.some((r: any) => r.requestid === req.body.requestid)).toBe(true);
    expect((await api.post(`/api/admin/access-requests/${req.body.requestid}/decision`, { status: 'approved' }, admin.token)).status).toBe(200);
    expect((await api.get('/api/seller/capabilities', user.token)).body.capabilities.find((c: any) => c.capability === 'discounts').enabled).toBe(true);
    expect((await api.get('/api/seller/coupons', user.token)).status).toBe(200);
    expect((await emailsSent()).some(e => e.template === 'access_request_approved')).toBe(true);

    // Features that do not exist yet are not requestable and say so.
    const caps = (await api.get('/api/seller/capabilities', user.token)).body.capabilities;
    expect(caps.find((c: any) => c.capability === 'pos')).toMatchObject({ available: false });
    const pos = await api.post('/api/seller/access-requests', { capability: 'pos' }, user.token);
    expect(pos.status).toBe(400);
    expect(pos.body.code).toBe('CAPABILITY_NOT_AVAILABLE');
  });
});

describe('capability enforcement and dunning', () => {
  it('pauses writes on a past-due plan and enforces every capability that has a screen', async () => {
    const { admin, sellerId, user } = await applySeller('TEST Dunning Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Dunning Plan' }, admin.token);
    await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid, status: 'past_due' }, admin.token);
    const cat = await anyCategory();
    const blocked = await api.post('/api/seller/products', productBody(cat), user.token);
    expect(blocked.status).toBe(402);
    expect(blocked.body.code).toBe('SUBSCRIPTION_INACTIVE');
    // Reads still work so the shop can ship existing orders.
    expect((await api.get('/api/seller/products', user.token)).status).toBe(200);

    await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid, status: 'active' }, admin.token);
    const caps = await api.get(`/api/admin/sellers/${sellerId}/capabilities`, admin.token);
    expect(caps.body.capabilities.find((c: any) => c.capability === 'catalog').enabled).toBe(true);

    const disable = (capability: string) => api.patch(`/api/admin/sellers/${sellerId}/capabilities`, { capability, enabled: false }, admin.token);
    expect((await disable('catalog')).status).toBe(200);
    expect((await api.get('/api/seller/products', user.token)).status).toBe(403);
    expect((await disable('orders')).status).toBe(200);
    expect((await api.get('/api/seller/orders', user.token)).status).toBe(403);
    expect((await disable('storefront')).status).toBe(200);
    expect((await api.patch('/api/seller/me', { company_name: 'Nope' }, user.token)).status).toBe(403);
    expect((await disable('staff')).status).toBe(200);
    expect((await api.get('/api/seller/team', user.token)).status).toBe(403);
    expect((await disable('payouts')).status).toBe(200);
    expect((await api.get('/api/seller/payouts', user.token)).status).toBe(403);
  });
});

describe('settlement runs', () => {
  it('gathers matured seller earnings, pays them and refuses to settle an item twice', async () => {
    const { admin, sellerId } = await applySeller('TEST Settlement Shop');
    const cat = await anyCategory();
    const product = await api.post('/api/admin/products', productBody(cat), admin.token);
    expect(product.status).toBe(201);
    const pid = product.body.productid;
    await api.patch(`/api/admin/products/${pid}/details`, { finalSale: true, sellerID: sellerId }, admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: pid, colorid: 0, sizeid: 0, quantity: 1 });
    expect(order.status).toBe(200);
    for (const status of ['Processing', 'Shipped', 'Delivered']) {
      expect((await api.patch(`/api/admin/orders/${order.body.orderid}/status`, { status }, admin.token)).status).toBe(200);
    }
    const today = new Date().toISOString().slice(0, 10);
    const run = await api.post('/api/admin/settlements', { from: today, to: today }, admin.token);
    expect(run.status).toBe(201);
    expect(run.body.total).toBeGreaterThan(0);
    const detail = await api.get(`/api/admin/settlements/${run.body.runid}`, admin.token);
    expect(detail.body.sellers[0].seller_id).toBe(sellerId);
    expect((await api.post('/api/admin/settlements', { from: today, to: today }, admin.token)).status).toBe(409); // nothing left

    expect((await api.patch(`/api/admin/settlements/${run.body.runid}/status`, { status: 'paid' }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM seller_payouts WHERE seller_id = $1 AND reference = $2`, [sellerId, `RUN-${run.body.runid}`])).rows[0].n).toBe(1);
    expect((await api.get('/api/admin/settlements', admin.token)).body.runs.find((r: any) => r.runid === run.body.runid).status).toBe('paid');
  });

  it('nets refunds out of a run and can transfer the run through Stripe', async () => {
    const { admin, sellerId } = await applySeller('TEST Refund Settlement Shop');
    const cat = await anyCategory();
    const product = await api.post('/api/admin/products', productBody(cat), admin.token);
    await api.patch(`/api/admin/products/${product.body.productid}/details`, { finalSale: true, sellerID: sellerId }, admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 });
    for (const status of ['Processing', 'Shipped', 'Delivered']) await api.patch(`/api/admin/orders/${order.body.orderid}/status`, { status }, admin.token);
    expect((await api.post(`/api/admin/orders/${order.body.orderid}/refund`, { amount: 20 }, admin.token)).status).toBe(200);
    const money = (await db.query(
      `SELECT p.amount, p.refunded_amount, oi.seller_earning FROM payments p JOIN orderitems oi ON oi.orderid = p.orderid WHERE p.orderid = $1 LIMIT 1`,
      [order.body.orderid])).rows[0];
    const expected = Math.round(Number(money.seller_earning) * (1 - Number(money.refunded_amount) / Number(money.amount)) * 100) / 100;
    await db.query(`UPDATE sellers SET stripe_account_id = 'acct_test_1', stripe_ready = true WHERE seller_id = $1`, [sellerId]);
    const today = new Date().toISOString().slice(0, 10);
    const run = await api.post('/api/admin/settlements', { from: today, to: today }, admin.token);
    expect(run.status).toBe(201);
    expect(run.body.total).toBe(expected);

    store.transfers.length = 0;
    expect((await api.patch(`/api/admin/settlements/${run.body.runid}/status`, { status: 'paid', viaStripe: true }, admin.token)).status).toBe(200);
    expect(store.transfers[0]).toMatchObject({ amount: Math.round(expected * 100), destination: 'acct_test_1' });
    const payout = (await db.query(`SELECT method, reference, amount FROM seller_payouts WHERE seller_id = $1 ORDER BY payoutid DESC LIMIT 1`, [sellerId])).rows[0];
    expect(payout).toMatchObject({ method: 'Stripe', reference: 'tr_test_1' });
    expect(Number(payout.amount)).toBe(expected);
  });

  it('lets the store claw back a refund that landed after a payout', async () => {
    const { admin, sellerId } = await applySeller('TEST Clawback Shop');
    const cat = await anyCategory();
    const product = await api.post('/api/admin/products', productBody(cat), admin.token);
    await api.patch(`/api/admin/products/${product.body.productid}/details`, { finalSale: true, sellerID: sellerId }, admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 });
    for (const status of ['Processing', 'Shipped', 'Delivered']) await api.patch(`/api/admin/orders/${order.body.orderid}/status`, { status }, admin.token);
    const today = new Date().toISOString().slice(0, 10);
    const run = await api.post('/api/admin/settlements', { from: today, to: today }, admin.token);
    expect((await api.patch(`/api/admin/settlements/${run.body.runid}/status`, { status: 'paid' }, admin.token)).status).toBe(200);

    expect((await api.post(`/api/admin/orders/${order.body.orderid}/refund`, { amount: 20 }, admin.token)).status).toBe(200);
    const owed = -(await api.get(`/api/admin/sellers/${sellerId}`, admin.token)).body.balance.available;
    expect(owed).toBeGreaterThan(0);
    expect((await api.post(`/api/admin/sellers/${sellerId}/clawbacks`, { amount: owed }, admin.token)).status).toBe(201);
    expect((await api.get(`/api/admin/sellers/${sellerId}`, admin.token)).body.balance.available).toBe(0);
    const row = (await db.query(`SELECT amount, method, reference FROM seller_payouts WHERE seller_id = $1 ORDER BY payoutid DESC LIMIT 1`, [sellerId])).rows[0];
    expect(row).toMatchObject({ method: 'Adjustment', reference: 'CLAWBACK' });
    expect(Number(row.amount)).toBeCloseTo(-owed, 2);
    // A second clawback is refused: the debt is settled.
    expect((await api.post(`/api/admin/sellers/${sellerId}/clawbacks`, { amount: 1 }, admin.token)).status).toBe(409);
  });

  it('cancelling a run releases its items for a later run', async () => {
    const { admin, sellerId } = await applySeller('TEST Cancel Shop');
    const cat = await anyCategory();
    const product = await api.post('/api/admin/products', productBody(cat), admin.token);
    await api.patch(`/api/admin/products/${product.body.productid}/details`, { finalSale: true, sellerID: sellerId }, admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 });
    for (const status of ['Processing', 'Shipped', 'Delivered']) await api.patch(`/api/admin/orders/${order.body.orderid}/status`, { status }, admin.token);
    const today = new Date().toISOString().slice(0, 10);
    const run = await api.post('/api/admin/settlements', { from: today, to: today }, admin.token);
    expect((await api.patch(`/api/admin/settlements/${run.body.runid}/status`, { status: 'cancelled' }, admin.token)).status).toBe(200);
    expect((await api.post('/api/admin/settlements', { from: today, to: today }, admin.token)).status).toBe(201);
  });
});

describe('vendor signup configuration', () => {
  it('can require a plan and can close applications', async () => {
    const admin = await makeUser('admin', false);
    expect((await api.put('/api/admin/settings', { vendorRequirePlan: 1 }, admin.token)).status).toBe(200);
    expect((await api.get('/api/vendor-config')).body).toMatchObject({ registrationOpen: true, requirePlan: true });
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Signup Plan', monthlyFee: 10 }, admin.token);

    const user = await makeUser();
    expect((await api.post('/api/seller/apply', { company_name: 'TEST No Plan', accept_terms: true }, user.token)).status).toBe(400);
    const applied = await api.post('/api/seller/apply', { company_name: 'TEST With Plan', accept_terms: true, planid: plan.body.plan.planid }, user.token);
    expect(applied.status).toBe(201);
    expect((await db.query(`SELECT planid, status FROM seller_subscriptions WHERE seller_id = $1`, [applied.body.seller_id])).rows[0]).toMatchObject({ planid: plan.body.plan.planid, status: 'active' });

    expect((await api.put('/api/admin/settings', { vendorRegistrationOpen: 0 }, admin.token)).status).toBe(200);
    expect((await api.get('/api/vendor-config')).body.registrationOpen).toBe(false);
    expect((await api.post('/api/seller/apply', { company_name: 'TEST Closed', accept_terms: true }, (await makeUser()).token)).status).toBe(403);
  });
});

describe('subscription billing', () => {
  it('opens Stripe Checkout for a paid plan and activates it from the webhook', async () => {
    const { admin, sellerId, user } = await applySeller('TEST Billing Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Paid Plan', monthlyFee: 50, commissionPercent: 8 }, admin.token);
    const checkout = await api.post('/api/seller/plan/checkout', { planid: plan.body.plan.planid }, user.token);
    expect(checkout.status).toBe(200);
    expect(String(checkout.body.url)).toMatch(/checkout\.stripe\.test/);

    const e = signedEvent('checkout.session.completed', {
      mode: 'subscription', subscription: 'sub_test_1', customer: 'cus_test_1',
      metadata: { seller_id: String(sellerId), plan_id: String(plan.body.plan.planid) },
    });
    const res = await request(app).post('/api/webhooks/stripe').set('stripe-signature', e.header).set('content-type', 'application/json').send(e.payload);
    expect(res.status).toBe(200);
    const sub = (await db.query(`SELECT planid, status, stripe_subscription_id, to_char(current_period_end,'YYYY-MM-DD') AS period_end FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0];
    expect(sub).toMatchObject({ planid: plan.body.plan.planid, status: 'active', stripe_subscription_id: 'sub_test_1' });
    expect(sub.period_end).not.toBeNull();

    // Cancelling a paid plan stops the renewal but keeps access until the period ends.
    const cancel = await api.post('/api/seller/plan/cancel', {}, user.token);
    expect(cancel.status).toBe(200);
    expect(cancel.body.atPeriodEnd).toBe(true);
    expect((await db.query(`SELECT status, cancel_at_period_end FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0]).toMatchObject({ status: 'active', cancel_at_period_end: true });

    const portal = await api.post('/api/seller/plan/portal', {}, user.token);
    expect(portal.status).toBe(200);
    expect(String(portal.body.url)).toMatch(/billing\.stripe/);
  });

  it('turns on Stripe Tax for the inline monthly price only when the store opts in', async () => {
    const { admin, user } = await applySeller('TEST Tax Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Tax Plan', monthlyFee: 30 }, admin.token);
    process.env.STRIPE_AUTOMATIC_TAX = 'on';
    try {
      expect((await api.post('/api/seller/plan/checkout', { planid: plan.body.plan.planid }, user.token)).status).toBe(200);
      expect(fakeStripe.checkout.sessions.create.mock.calls.at(-1)?.[0]).toMatchObject({ automatic_tax: { enabled: true }, customer_update: { address: 'auto' } });
    } finally { delete process.env.STRIPE_AUTOMATIC_TAX; }
  });

  it('starts a trial without a card, then requires checkout for a paid plan', async () => {
    const { admin, sellerId, user } = await applySeller('TEST Trial Shop');
    const trial = await api.post('/api/admin/vendor-plans', { name: 'TEST Trial Plan', monthlyFee: 50, trialDays: 14 }, admin.token);
    const first = await api.post('/api/seller/plan/checkout', { planid: trial.body.plan.planid }, user.token);
    expect(first.body).toMatchObject({ started: true });
    expect((await db.query(`SELECT status FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0].status).toBe('trial');

    const paid = await api.post('/api/admin/vendor-plans', { name: 'TEST Paid Two', monthlyFee: 60 }, admin.token);
    const second = await api.post('/api/seller/plan/checkout', { planid: paid.body.plan.planid }, user.token);
    expect(String(second.body.url)).toMatch(/checkout\.stripe\.test/);
    // The local plan is unchanged until Stripe confirms.
    expect((await db.query(`SELECT planid FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0].planid).toBe(trial.body.plan.planid);

    // A trial without Stripe stops immediately.
    const cancel = await api.post('/api/seller/plan/cancel', {}, user.token);
    expect(cancel.body).toMatchObject({ atPeriodEnd: false });
    expect((await db.query(`SELECT status FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0].status).toBe('cancelled');
    expect((await api.get('/api/seller/me', user.token)).body.seller.subscription_status).toBe('cancelled');
  });
});

describe('seller team', () => {
  it('lets the owner add staff, limits sections, enforces the plan team limit and refuses staff managing staff', async () => {
    const { admin, sellerId, user: owner } = await applySeller('TEST Team Shop');
    const plan = await api.post('/api/admin/vendor-plans', { name: 'TEST Team Plan', staffLimit: 1 }, admin.token);
    await api.put(`/api/admin/sellers/${sellerId}/plan`, { planid: plan.body.plan.planid }, admin.token);
    const staff = await makeUser();
    const added = await api.post('/api/seller/team', { email: staff.email, position: 'Packer', permissions: { orders: true, returns: true, messages: true } }, owner.token);
    expect(added.status).toBe(201);

    const me = await api.get('/api/seller/me', staff.token);
    expect(me.status).toBe(200);
    expect(me.body.seller).toMatchObject({ is_staff: true });
    expect(me.body.balance).toBeNull();
    expect((await api.get('/api/seller/orders', staff.token)).status).toBe(200);
    const denied = await api.get('/api/seller/earnings', staff.token);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('SELLER_PERMISSION');
    expect((await api.post('/api/seller/team', { email: 'someone@test.local' }, staff.token)).status).toBe(403);

    expect((await emailsSent()).some(e => e.template === 'seller_staff_added')).toBe(true);
    const second = await makeUser();
    const over = await api.post('/api/seller/team', { email: second.email }, owner.token);
    expect(over.status).toBe(409);
    expect(over.body.error).toMatch(/allows 1 staff/i);

    // Pausing signs the staff member out.
    expect((await api.patch(`/api/seller/team/${added.body.staffid}`, { active: false }, owner.token)).status).toBe(200);
    expect((await api.get('/api/seller/me', staff.token)).status).toBe(401);
  });

  it('shows when a team member was last active and what they changed', async () => {
    const { user: owner } = await applySeller('TEST Activity Shop');
    const staff = await makeUser();
    const added = await api.post('/api/seller/team', {
      email: staff.email, position: 'Warehouse', permissions: { orders: true, returns: true, messages: true, profile: true },
    }, owner.token);
    expect(added.status).toBe(201);

    expect((await api.get('/api/seller/me', staff.token)).status).toBe(200);
    expect((await api.patch('/api/seller/me', { tagline: 'Packed by the team' }, staff.token)).status).toBe(200);

    let activity: any[] = [];
    for (let i = 0; i < 20 && !activity.length; i++) {
      await new Promise(r => setTimeout(r, 25));
      const r = await api.get(`/api/seller/team/${added.body.staffid}/activity`, owner.token);
      expect(r.status).toBe(200);
      activity = r.body.activity;
    }
    expect(activity[0]).toMatchObject({ action: 'PATCH me' });

    const team = (await api.get('/api/seller/team', owner.token)).body.staff.find((s: any) => s.staffid === added.body.staffid);
    expect(team.last_seen_at).not.toBeNull();
  });
});

describe('team / staff', () => {
  it('adds a support person, limits their sections, pauses them and removes them', async () => {
    const admin = await makeUser('admin', false);
    const staff = await makeUser();
    // makeUser gives an @test.local email; staff are matched by email.
    const added = await api.post('/api/admin/staff', { email: staff.email, department: 'Support', permissions: { orders: true, customers: false }, posAccess: true }, admin.token);
    expect(added.status).toBe(201);
    expect((await db.query(`SELECT role FROM users WHERE userid = $1`, [staff.userid])).rows[0].role).toBe('support');
    expect((await api.get('/api/admin/staff', admin.token)).body.staff.find((s: any) => s.userid === staff.userid)).toMatchObject({ department: 'Support', pos_access: true, active: true });
    expect((await emailsSent()).some(e => e.template === 'staff_added')).toBe(true);

    // Orders are allowed, customers are not (the permission map).
    expect((await api.get('/api/admin/orders', staff.token)).status).toBe(200);
    const denied = await api.get('/api/admin/customers', staff.token);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('STAFF_SECTION');

    expect((await api.patch(`/api/admin/staff/${staff.userid}`, { active: false }, admin.token)).status).toBe(200);
    const paused = await api.get('/api/admin/orders', staff.token);
    // Changing the role bumps token_version, so the old session is signed out (401); either way access is gone.
    expect([401, 403]).toContain(paused.status);

    expect((await api.patch(`/api/admin/staff/${staff.userid}`, { active: true }, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/staff/${staff.userid}`, {}, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT role FROM users WHERE userid = $1`, [staff.userid])).rows[0].role).toBe('customer');
  });
});
