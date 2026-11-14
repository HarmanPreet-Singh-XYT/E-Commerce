import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(async () => {
  await resetData();
  await db.query(`DELETE FROM product_specs`);
  await db.query(`DELETE FROM reviews`);
  await db.query(`DELETE FROM shipping_services WHERE country <> 'US' OR name LIKE 'TEST %'`);
  await db.query(`DELETE FROM newsletter_subscribers WHERE email LIKE '%@test.local'`);
});

describe('compare', () => {
  it('returns the chosen products in the shopper’s order, with specs and stock', async () => {
    const a = await makeProduct({ price: 100 });
    const b = await makeProduct({ price: 50 });
    await db.query(`UPDATE products SET title = 'TEST Compare A' WHERE productid = $1`, [a.productid]);
    await db.query(`INSERT INTO product_specs (productid, group_name, label, value) VALUES ($1,'Display','Size','6.1 inch')`, [a.productid]);
    const r = await api.get(`/api/compare?ids=${b.productid},${a.productid}`);
    expect(r.status).toBe(200);
    expect(r.body.products.map((p: any) => p.productid)).toEqual([b.productid, a.productid]);
    expect(r.body.products[1].specs[0]).toMatchObject({ group: 'Display', label: 'Size', value: '6.1 inch' });
    expect(r.body.products[1]).toHaveProperty('stock');
  });

  it('drops archived or unknown ids and caps the list at four', async () => {
    const products = await Promise.all([1, 2, 3, 4, 5, 6].map(() => makeProduct()));
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [products[0].productid]);
    const ids = products.map(p => p.productid).concat(9_999_999).join(',');
    const r = await api.get(`/api/compare?ids=${ids}`);
    expect(r.status).toBe(200);
    expect(r.body.products).toHaveLength(4);
    expect(r.body.products.some((p: any) => p.productid === products[0].productid)).toBe(false);
    expect(r.body.dropped).toContain(products[0].productid);
    expect(r.body.dropped).toContain(9_999_999);
    expect((await api.get('/api/compare?ids=abc,0,-1')).status).toBe(400);
    expect((await api.get('/api/compare')).status).toBe(400);
  });
});

describe('product specifications', () => {
  it('accepts specifications when a product is created', async () => {
    const admin = await makeUser('admin', false);
    const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
    const r = await api.post('/api/admin/products', {
      title: 'TEST Spec Product', description: 'Has specs', categoryID: cat, price: 10, discount: 9, stock: 5,
      images: [{ link: 'https://cdn.example.com/a.png', alt: 'front' }],
      specs: [{ group: 'Display', label: 'Size', value: '6.1 inch' }, { label: 'Weight', value: '162 g' }],
    }, admin.token);
    expect(r.status).toBe(201);
    const rows = (await db.query(`SELECT group_name, label, value FROM product_specs WHERE productid = $1 ORDER BY sort_order`, [r.body.productid])).rows;
    expect(rows).toEqual([
      { group_name: 'Display', label: 'Size', value: '6.1 inch' },
      { group_name: null, label: 'Weight', value: '162 g' },
    ]);
    // Blank rows are refused rather than stored.
    const bad = await api.post('/api/admin/products', {
      title: 'TEST Bad Specs', description: 'd', categoryID: cat, price: 10, discount: 9, stock: 5,
      images: [{ link: 'https://cdn.example.com/a.png', alt: 'front' }], specs: [{ label: '', value: 'x' }],
    }, admin.token);
    expect(bad.status).toBe(400);
  });

  it('lets an admin replace the spec list and shows it on the product page', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct();
    const save = await api.put(`/api/admin/products/${p.productid}/specs`, { specs: [
      { group: 'Display', label: 'Size', value: '6.1 inch' },
      { group: 'Display', label: 'Refresh', value: '120 Hz' },
      { label: 'Weight', value: '162 g' },
    ] }, admin.token);
    expect(save.status).toBe(200);
    const shown = await api.get(`/api/product/${p.productid}`);
    expect(shown.body.data.specs).toHaveLength(3);
    expect(shown.body.data.specs[0]).toMatchObject({ group: 'Display', label: 'Size', value: '6.1 inch' });

    // Replacing with an empty list hides the tab's content.
    expect((await api.put(`/api/admin/products/${p.productid}/specs`, { specs: [] }, admin.token)).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).body.data.specs).toEqual([]);
    // Admin-only, and blank labels/values are refused.
    expect((await api.put(`/api/admin/products/${p.productid}/specs`, { specs: [{ label: 'x', value: 'y' }] }, customer.token)).status).toBe(403);
    expect((await api.put(`/api/admin/products/${p.productid}/specs`, { specs: [{ label: '', value: 'y' }] }, admin.token)).status).toBe(400);
    expect((await api.put(`/api/admin/products/${p.productid}/specs`, { specs: [{ label: 'x', value: '' }] }, admin.token)).status).toBe(400);
  });
});

describe('delivery services', () => {
  it('prices services for the basket, honours free-over, and is admin-managed', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const created = await api.post('/api/admin/shipping-services', { country: 'US', name: 'TEST Courier', rate: 12.5, minDays: 2, maxDays: 4, freeOver: 100, sortOrder: 9 }, admin.token);
    expect(created.status).toBe(201);
    const id = created.body.service.serviceid;

    const under = await api.get('/api/shipping/options?country=US&subtotal=50');
    expect(under.status).toBe(200);
    expect(under.body.services.find((s: any) => s.serviceid === id)).toMatchObject({ name: 'TEST Courier', price: 12.5, free: false });
    const over = await api.get('/api/shipping/options?country=US&subtotal=150');
    expect(over.body.services.find((s: any) => s.serviceid === id)).toMatchObject({ price: 0, free: true });

    // The chosen service's price is re-resolved server-side, not trusted from the browser.
    const p = await makeProduct({ price: 100 });
    const quote = await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod', shippingServiceId: id });
    expect(quote.status).toBe(200);
    expect(quote.body.pricing.shipping).toBe(0); // basket is over the free-over threshold
    const other = await makeProduct({ price: 40 });
    expect((await api.post('/api/checkout/quote', { userid: customer.userid, ...other, method: 'cod', shippingServiceId: id })).body.pricing.shipping).toBe(12.5);
    // A service for another country is refused for this address.
    const foreign = await api.post('/api/admin/shipping-services', { country: 'JP', name: 'TEST Japan', rate: 8 }, admin.token);
    expect((await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod', shippingServiceId: foreign.body.service.serviceid })).body.code).toBe('SHIPPING_UNAVAILABLE');

    expect((await api.post('/api/admin/shipping-services', { country: 'US', name: 'TEST Courier', rate: 1 }, admin.token)).status).toBe(409);
    expect((await api.post('/api/admin/shipping-services', { country: 'US', name: 'x', rate: 1 }, customer.token)).status).toBe(403);
    expect((await api.delete(`/api/admin/shipping-services/${id}`, {}, admin.token)).status).toBe(200);
  });
});

describe('review replies and sorting', () => {
  it('stores one public reply per review and exposes it with the reviews', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct();
    const rev = (await db.query(
      `INSERT INTO reviews (userid, productid, rating, title, comment) VALUES ($1,$2,4,'Good','Works well') RETURNING reviewid`, [customer.userid, p.productid])).rows[0].reviewid;

    expect((await api.post(`/api/admin/reviews/${rev}/reply`, { reply: 'Thanks for the feedback!' }, admin.token)).status).toBe(200);
    const shown = await api.get(`/api/product/${p.productid}`);
    expect(shown.body.data.reviews[0]).toMatchObject({ reply_text: 'Thanks for the feedback!' });
    expect(shown.body.data.reviews[0].replied_at).toBeTruthy();
    const list = await api.get(`/api/reviews/${p.productid}?sort=highest`);
    expect(list.body.data[0].reply_text).toBe('Thanks for the feedback!');

    // An empty reply removes it.
    expect((await api.post(`/api/admin/reviews/${rev}/reply`, { reply: '' }, admin.token)).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).body.data.reviews[0].reply_text).toBeNull();
    expect((await api.post(`/api/admin/reviews/${rev}/reply`, { reply: 'x' }, customer.token)).status).toBe(403);
  });
});

describe('guest order lookup', () => {
  it('finds a guest order from its number and the email or phone used, and returns a working link', async () => {
    const customer = await makeUser();
    const p = await makeProduct();
    const orderid = (await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...p })).body.orderid;
    await db.query(`UPDATE orders SET contact_email = $2 WHERE orderid = $1`, [orderid, customer.email]);

    const byEmail = await api.post('/api/track/lookup', { orderNumber: orderid, contact: customer.email });
    expect(byEmail.status).toBe(200);
    expect((await api.get(`/api/track/${byEmail.body.token}`)).status).toBe(200);

    const phone = (await db.query(`SELECT mobile_number FROM users WHERE userid = $1`, [customer.userid])).rows[0].mobile_number;
    expect((await api.post('/api/track/lookup', { orderNumber: orderid, contact: phone })).status).toBe(200);

    // Same answer for a wrong contact and a missing order: no probing.
    const wrong = await api.post('/api/track/lookup', { orderNumber: orderid, contact: 'someone@else.test' });
    expect(wrong.status).toBe(404);
    expect(wrong.body.error).toMatch(/could not find/i);
    expect((await api.post('/api/track/lookup', { orderNumber: 9_999_999, contact: customer.email })).body.error).toBe(wrong.body.error);
    expect((await api.post('/api/track/lookup', { orderNumber: 'abc', contact: customer.email })).status).toBe(400);
  });
});

describe('newsletter double opt-in', () => {
  it('keeps a new subscriber pending until they click the emailed link', async () => {
    const email = `double${Date.now()}@test.local`;
    expect((await api.post('/api/newsletter/subscribe', { email })).status).toBe(200);
    const row = (await db.query(`SELECT status, confirm_token, confirmed_at FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0];
    expect(row).toMatchObject({ status: 'pending', confirmed_at: null });
    expect(row.confirm_token).toBeTruthy();

    expect((await api.get(`/api/newsletter/confirm?token=${row.confirm_token}`)).status).toBe(200);
    const after = (await db.query(`SELECT status, confirm_token, confirmed_at FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0];
    expect(after.status).toBe('confirmed');
    expect(after.confirm_token).toBeNull();
    expect(after.confirmed_at).not.toBeNull();
    // A token cannot be used twice.
    expect((await api.get(`/api/newsletter/confirm?token=${row.confirm_token}`)).status).toBe(400);
    expect((await api.get('/api/newsletter/confirm?token=short')).status).toBe(400);
  });
});
