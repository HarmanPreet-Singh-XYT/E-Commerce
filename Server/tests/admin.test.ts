import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeCoupon, makeProduct, makeUser, resetData, stockOf } from './helpers';

beforeEach(resetData);

const ADMIN_ROUTES: [string, string][] = [
  ['get', '/api/admin/me'], ['get', '/api/admin/stats'], ['get', '/api/admin/stats/overview'], ['get', '/api/admin/find?q=ab'], ['get', '/api/admin/attention'], ['get', '/api/admin/orders'], ['get', '/api/admin/orders/1'],
  ['patch', '/api/admin/orders/1/status'], ['post', '/api/admin/orders/1/refund'], ['get', '/api/admin/products'],
  ['patch', '/api/admin/products/1'], ['post', '/api/admin/products/1/stock'], ['get', '/api/admin/returns'],
  ['patch', '/api/admin/returns/1'], ['get', '/api/admin/coupons'], ['post', '/api/admin/coupons'],
  ['patch', '/api/admin/coupons/1'], ['post', '/api/admin/coupons/1/assign'],
];

describe('admin authorization', () => {
  it.each(ADMIN_ROUTES)('%s %s rejects requests with no user token', async (method, url) => {
    const res = method === 'get' ? await api.get(url) : await (api as any)[method](url, {});
    expect(res.status).toBe(401);
  });

  it.each(ADMIN_ROUTES)('%s %s rejects a logged-in non-admin', async (method, url) => {
    const customer = await makeUser();
    const res = method === 'get' ? await api.get(url, customer.token) : await (api as any)[method](url, {}, customer.token);
    expect(res.status).toBe(403);
  });

  it('rejects forged, expired and wrong-key tokens', async () => {
    const admin = await makeUser('admin', false);
    const forged = jwt.sign({ userID: admin.userid }, 'some-other-key');
    const expired = jwt.sign({ userID: admin.userid }, process.env.JWT_ENCRYPTION_KEY as string, { expiresIn: -10 });
    expect((await api.get('/api/admin/me', forged)).status).toBe(401);
    expect((await api.get('/api/admin/me', expired)).status).toBe(401);
    expect((await api.get('/api/admin/me', 'not.a.jwt')).status).toBe(401);
  });

  it('cannot self-promote by putting role=admin in the token', async () => {
    const customer = await makeUser();
    const token = jwt.sign({ userID: customer.userid, role: 'admin' }, process.env.JWT_ENCRYPTION_KEY as string);
    expect((await api.get('/api/admin/me', token)).status).toBe(403);
  });

  it('reads the role from the database on every request, so demotion is immediate', async () => {
    const admin = await makeUser('admin', false);
    expect((await api.get('/api/admin/me', admin.token)).status).toBe(200);
    await db.query(`UPDATE users SET role = 'customer' WHERE userid = $1`, [admin.userid]);
    expect((await api.get('/api/admin/me', admin.token)).status).toBe(403);
  });

  it('still requires the shared API secret', async () => {
    const admin = await makeUser('admin', false);
    const request = (await import('supertest')).default;
    const { app } = await import('./helpers');
    const res = await request(app).get('/api/admin/me').set('x-user-token', admin.token);
    expect(res.status).toBe(401);
  });
});

describe('dashboard stats', () => {
  it('summarises revenue, statuses, low stock and top sellers', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const low = await makeProduct({ stock: 3, price: 20 });
    const fine = await makeProduct({ stock: 500, price: 30 });
    await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...low });
    await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...fine });

    const res = await api.get('/api/admin/stats', admin.token);
    expect(res.status).toBe(200);
    expect(res.body.revenue.orders).toBe(2);
    expect(res.body.revenue.gross).toBe(40 + 50); // (20+5+15) + (30+5+15)
    expect(res.body.ordersByStatus).toContainEqual({ status: 'Confirmed', count: 2 });
    expect(res.body.lowStock.map((p: any) => p.productid)).toContain(low.productid);
    expect(res.body.lowStock.map((p: any) => p.productid)).not.toContain(fine.productid);
    expect(res.body.topProducts.length).toBeGreaterThan(0);

    // The windowed dashboard: this period, the one before, a gap-free daily series, and what actually sold in it.
    const ov = await api.get('/api/admin/stats/overview?days=7', admin.token);
    expect(ov.status).toBe(200);
    expect(ov.body.days).toBe(7);
    expect(ov.body.current.orders).toBe(2);
    expect(ov.body.current.revenue).toBe(90);
    expect(ov.body.previous.orders).toBe(0);
    expect(ov.body.daily).toHaveLength(7);
    expect(ov.body.topProducts.map((p: any) => p.units)).toEqual([1, 1]);
    expect(ov.body.recentOrders).toHaveLength(2);
    expect(ov.body.byMethod.map((m: any) => m.method)).toContain('Payment on Delivery');
    // An unsupported window falls back to 30 days rather than building an arbitrary query.
    expect((await api.get('/api/admin/stats/overview?days=9999', admin.token)).body.days).toBe(30);
  });
});

describe('orders listing', () => {
  it('filters by status and searches by email, order id and tracking number', async () => {
    const admin = await makeUser('admin', false);
    const a = await makeUser();
    const b = await makeUser();
    const p = await makeProduct();
    const oa = (await api.post('/api/payment-on-delivery/create-order', { userid: a.userid, ...p })).body.orderid;
    const ob = (await api.post('/api/payment-on-delivery/create-order', { userid: b.userid, ...p })).body.orderid;
    await api.patch(`/api/admin/orders/${ob}/status`, { status: 'Shipped', trackingnumber: 'ZZTRACK99' }, admin.token);

    const all = await api.get('/api/admin/orders', admin.token);
    expect(all.body.total).toBe(2);
    expect((await api.get('/api/admin/orders?status=Shipped', admin.token)).body.orders.map((o: any) => o.orderid)).toEqual([ob]);
    expect((await api.get(`/api/admin/orders?q=${encodeURIComponent(a.email)}`, admin.token)).body.orders.map((o: any) => o.orderid)).toEqual([oa]);
    expect((await api.get(`/api/admin/orders?q=${oa}`, admin.token)).body.orders.map((o: any) => o.orderid)).toContain(oa);
    expect((await api.get('/api/admin/orders?q=ZZTRACK99', admin.token)).body.orders.map((o: any) => o.orderid)).toEqual([ob]);
    expect((await api.get('/api/admin/orders?limit=1&page=2', admin.token)).body.orders).toHaveLength(1);
  });

  it('is safe against SQL injection in the search box', async () => {
    const admin = await makeUser('admin', false);
    const res = await api.get(`/api/admin/orders?q=${encodeURIComponent("' OR 1=1; DROP TABLE orders; --")}`, admin.token);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect((await db.query(`SELECT to_regclass('orders') AS t`)).rows[0].t).toBe('orders');
  });

  it('rejects an invalid status filter', async () => {
    const admin = await makeUser('admin', false);
    expect((await api.get('/api/admin/orders?status=Bogus', admin.token)).status).toBe(400);
  });

  it('returns full order detail with items, history and returns', async () => {
    const admin = await makeUser('admin', false);
    const c = await makeUser();
    const p = await makeProduct({ price: 25 });
    const id = (await api.post('/api/payment-on-delivery/create-order', { userid: c.userid, ...p })).body.orderid;
    const res = await api.get(`/api/admin/orders/${id}`, admin.token);
    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({ orderid: id, email: c.email, paymentmethod: 'Payment on Delivery', city: 'Testville' });
    expect(res.body.items).toMatchObject([{ productid: p.productid, quantity: 1, unit_price: '25.00' }]);
    expect(res.body.history).toHaveLength(1);
    expect((await api.get('/api/admin/orders/987654', admin.token)).status).toBe(404);
  });
});

describe('product and stock management', () => {
  it('edits price, discount, title and stock', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 10, stock: 5 });
    const res = await api.patch(`/api/admin/products/${p.productid}`, { title: 'TEST Renamed', discount: 7.5, stock: 40 }, admin.token);
    expect(res.status).toBe(200);
    expect(res.body.product).toMatchObject({ title: 'TEST Renamed', discount: '7.50', stock: 40 });
    expect((await api.patch(`/api/admin/products/${p.productid}`, {}, admin.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/products/${p.productid}`, { stock: -1 }, admin.token)).status).toBe(400);
    expect((await api.patch('/api/admin/products/999999', { stock: 1 }, admin.token)).status).toBe(404);
  });

  it('adjusts stock relatively and never below zero', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ stock: 5 });
    expect((await api.post(`/api/admin/products/${p.productid}/stock`, { delta: 20 }, admin.token)).body.product.stock).toBe(25);
    expect((await api.post(`/api/admin/products/${p.productid}/stock`, { delta: -25 }, admin.token)).body.product.stock).toBe(0);
    const under = await api.post(`/api/admin/products/${p.productid}/stock`, { delta: -1 }, admin.token);
    expect(under.status).toBe(409);
    expect(await stockOf(p.productid)).toBe(0);
    expect((await api.post('/api/admin/products/999999/stock', { delta: 1 }, admin.token)).status).toBe(404);
  });

  it('lists products with a low-stock filter', async () => {
    const admin = await makeUser('admin', false);
    const low = await makeProduct({ stock: 2 });
    await makeProduct({ stock: 900 });
    const res = await api.get('/api/admin/products?lowStock=true&q=TEST', admin.token);
    expect(res.body.products.map((x: any) => x.productid)).toEqual([low.productid]);
  });

  it('serialises concurrent stock adjustments without losing updates', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ stock: 0 });
    await Promise.all(Array.from({ length: 10 }, () => api.post(`/api/admin/products/${p.productid}/stock`, { delta: 5 }, admin.token)));
    expect(await stockOf(p.productid)).toBe(50);
  });
});

describe('coupon management', () => {
  it('creates, deactivates and assigns coupons', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const create = await api.post('/api/admin/coupons', {
      code: 't_launch10', discountpercentage: 10, maxdiscountamount: 25, minpurchaseamount: 30, usage_limit: 100, is_public: false,
    }, admin.token);
    expect(create.status).toBe(201);
    expect(create.body.coupon).toMatchObject({ code: 'T_LAUNCH10', is_public: false, active: true });
    const id = create.body.coupon.couponid;

    expect((await api.post('/api/admin/coupons', { code: 'T_LAUNCH10', discountpercentage: 5 }, admin.token)).status).toBe(409);
    expect((await api.post('/api/admin/coupons', { code: '!!', discountpercentage: 5 }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/coupons', { code: 'T_TOO_BIG', discountpercentage: 150 }, admin.token)).status).toBe(400);

    const p = await makeProduct({ price: 100 });
    const pay = () => api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod', couponCode: 'T_LAUNCH10' });
    expect((await pay()).status).toBe(422); // private, not assigned yet
    expect((await api.post(`/api/admin/coupons/${id}/assign`, { userid: customer.userid }, admin.token)).status).toBe(200);
    expect((await pay()).body.coupon.discount).toBe(10);
    expect((await api.patch(`/api/admin/coupons/${id}`, { active: false }, admin.token)).body.coupon.active).toBe(false);
    expect((await pay()).status).toBe(422);
    expect((await api.get('/api/admin/coupons', admin.token)).body.coupons.some((c: any) => c.code === 'T_LAUNCH10')).toBe(true);
  });

  it('fails assigning to an unknown user', async () => {
    const admin = await makeUser('admin', false);
    const c = await makeCoupon();
    expect((await api.post(`/api/admin/coupons/${c.couponid}/assign`, { userid: 999999999 }, admin.token)).status).toBe(404);
  });
});

describe('admin header search and bell', () => {
  it('finds orders, customers and products from one box, and treats % and _ literally', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const product = await makeProduct({ stock: 50, price: 20 });
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...product }, customer.token);
    await db.query(`UPDATE products SET title = 'TEST Zebra Mug' WHERE productid = $1`, [product.productid]);

    const byTitle = await api.get('/api/admin/find?q=zebra', admin.token);
    expect(byTitle.status).toBe(200);
    expect(byTitle.body.products.map((p: any) => p.productid)).toContain(product.productid);

    const byId = await api.get(`/api/admin/find?q=${order.body.orderid}`, admin.token);
    expect(byId.body.orders.map((o: any) => o.orderid)).toContain(order.body.orderid);

    expect((await api.get('/api/admin/find?q=a', admin.token)).body).toEqual({ orders: [], customers: [], products: [] });
    // A bare wildcard must not match everything.
    expect((await api.get('/api/admin/find?q=%25%25', admin.token)).body.products).toEqual([]);
  });

  it('counts what is waiting, and leaves out what is not', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const product = await makeProduct({ stock: 50, price: 20 });
    await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...product }, customer.token);
    const res = await api.get('/api/admin/attention', admin.token);
    expect(res.status).toBe(200);
    expect(res.body.items.find((i: any) => i.key === 'orders')).toMatchObject({ count: 1, href: '/admin/orders?status=Confirmed' });
    expect(res.body.items.find((i: any) => i.key === 'returns')).toBeUndefined();
  });
});
