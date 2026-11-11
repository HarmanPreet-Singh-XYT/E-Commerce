import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, emailsSent, flushEmails, makeProduct, makeUser, resetData } from './helpers';
import { computePricing } from '../lib/pricing';
import { resendEmail, retryFailedEmails, sendTemplate, setTransport } from '../lib/mailer';

const clean = async () => {
  await db.query(`DELETE FROM brands WHERE name LIKE 'TEST %'`);
  await db.query(`DELETE FROM collections WHERE name LIKE 'TEST %'`);
  await db.query(`DELETE FROM search_log`);
  await db.query(`DELETE FROM newsletter_subscribers WHERE email LIKE '%@test.local'`);
};
beforeEach(async () => { await resetData(); await clean(); });

describe('brands and collections', () => {
  it('lets an admin create a brand, put a product under it and shoppers browse by brand', async () => {
    const admin = await makeUser('admin');
    const brand = await api.post('/api/admin/brands', { name: 'TEST Acme Co', featured: true }, admin.token);
    expect(brand.status).toBe(201);
    expect(brand.body.brand.slug).toBe('test-acme-co');
    expect((await api.post('/api/admin/brands', { name: 'test acme co' }, admin.token)).status).toBe(409);

    const p = await makeProduct(); const other = await makeProduct();
    expect((await api.patch(`/api/admin/products/${p.productid}/details`, { brandID: brand.body.brand.brandid }, admin.token)).status).toBe(200);
    expect((await api.patch(`/api/admin/products/${p.productid}/details`, { brandID: 999999 }, admin.token)).status).toBe(404);

    const list = await api.get('/api/brands');
    expect(list.body.brands.find((b: any) => b.slug === 'test-acme-co')).toMatchObject({ products: 1, featured: true });
    const items = await api.get('/api/brands/test-acme-co/products');
    expect(items.body.products.map((x: any) => x.productid)).toEqual([p.productid]);
    expect(items.body.products[0].brand).toBe('TEST Acme Co');
    expect(items.body.products.some((x: any) => x.productid === other.productid)).toBe(false);
    expect((await api.get(`/api/product/${p.productid}`)).body.data).toMatchObject({ brand: 'TEST Acme Co', brandslug: 'test-acme-co' });
    expect((await api.get('/api/brands/nope-nope/products')).status).toBe(404);

    // Deleting a brand keeps its products.
    expect((await api.delete(`/api/admin/brands/${brand.body.brand.brandid}`, {}, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT brandid FROM products WHERE productid = $1`, [p.productid])).rows[0].brandid).toBeNull();
  });

  it('keeps brand and collection management away from support staff and customers', async () => {
    const customer = await makeUser();
    expect((await api.post('/api/admin/brands', { name: 'TEST Nope' }, customer.token)).status).toBe(403);
    expect((await api.post('/api/admin/collections', { name: 'TEST Nope' }, customer.token)).status).toBe(403);
  });

  it('groups products in a collection, hides inactive ones, and ignores archived products', async () => {
    const admin = await makeUser('admin');
    const a = await makeProduct(); const b = await makeProduct();
    const col = await api.post('/api/admin/collections', { name: 'TEST Summer Picks' }, admin.token);
    expect(col.status).toBe(201);
    const id = col.body.collection.collectionid;
    expect((await api.put(`/api/admin/collections/${id}/products`, { productIDs: [a.productid, b.productid, a.productid] }, admin.token)).body.products).toBe(2);
    expect((await api.put(`/api/admin/collections/${id}/products`, { productIDs: [a.productid, 999999] }, admin.token)).status).toBe(404);

    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [b.productid]);
    const shown = await api.get('/api/collections/test-summer-picks/products');
    expect(shown.body.products.map((x: any) => x.productid)).toEqual([a.productid]);
    expect((await api.get('/api/collections')).body.collections.find((c: any) => c.slug === 'test-summer-picks').products).toBe(1);

    await api.patch(`/api/admin/collections/${id}`, { active: false }, admin.token);
    expect((await api.get('/api/collections/test-summer-picks/products')).status).toBe(404);
    expect((await api.get('/api/collections')).body.collections.some((c: any) => c.slug === 'test-summer-picks')).toBe(false);
  });
});

describe('tax classes', () => {
  it('charges each class its own rate, and shares a discount out in proportion', () => {
    process.env.TAX_RATE_PERCENT = '10'; process.env.TAX_RATE_REDUCED_PERCENT = '5';
    try {
      const lines = [{ taxClass: 'standard' as const, subtotal: 100 }, { taxClass: 'reduced' as const, subtotal: 100 }, { taxClass: 'zero' as const, subtotal: 100 }];
      expect(computePricing({ subtotal: 300, taxLines: lines }).tax).toBe(15); // 10 + 5 + 0
      expect(computePricing({ subtotal: 300, discount: 30, taxLines: lines }).tax).toBe(13.5); // everything 10% cheaper
      expect(computePricing({ subtotal: 300 }).tax).toBe(30); // no classes given: all standard
    } finally { delete process.env.TAX_RATE_PERCENT; delete process.env.TAX_RATE_REDUCED_PERCENT; }
  });

  it('applies a product’s class at checkout', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    const customer = await makeUser();
    const std = await makeProduct({ price: 100 }); const zero = await makeProduct({ price: 100 });
    await db.query(`UPDATE products SET tax_class = 'zero' WHERE productid = $1`, [zero.productid]);
    const quoteOf = (p: typeof std) => api.post('/api/checkout/quote', { userid: customer.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1, method: 'cod' }, customer.token);
    expect((await quoteOf(std)).body.pricing.tax).toBe(10);
    expect((await quoteOf(zero)).body.pricing.tax).toBe(0);
    delete process.env.TAX_RATE_PERCENT;
  });
});

describe('return rules per product', () => {
  const deliver = async (setup: (productid: number) => Promise<void>, deliveredDaysAgo = 0) => {
    const customer = await makeUser(); const admin = await makeUser('admin', false);
    const p = await makeProduct();
    await setup(p.productid);
    const orderid = (await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, ...p })).body.orderid;
    await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Shipped' }, admin.token);
    await api.patch(`/api/admin/orders/${orderid}/status`, { status: 'Delivered' }, admin.token);
    await db.query(`UPDATE orders SET delivered_at = now() - make_interval(days => $2) WHERE orderid = $1`, [orderid, deliveredDaysAgo]);
    return { customer, orderid };
  };
  const ask = (c: { token: string }, orderID: number) => api.post('/api/user/returns', { userIDToken: c.token, orderID, reason: 'Does not fit' });

  it('refuses a return on a final-sale product', async () => {
    const { customer, orderid } = await deliver(async id => { await db.query(`UPDATE products SET final_sale = true WHERE productid = $1`, [id]); });
    const r = await ask(customer, orderid);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/final sale/i);
  });

  it('uses the product’s own window instead of the store’s', async () => {
    const shortWin = await deliver(async id => { await db.query(`UPDATE products SET return_window_days = 2 WHERE productid = $1`, [id]); }, 5);
    const r = await ask(shortWin.customer, shortWin.orderid);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/2-day/);
    const longWin = await deliver(async id => { await db.query(`UPDATE products SET return_window_days = 90 WHERE productid = $1`, [id]); }, 60);
    expect((await ask(longWin.customer, longWin.orderid)).status).toBe(201);
    const normal = await deliver(async () => {}, 60); // store default is 30 days
    expect((await ask(normal.customer, normal.orderid)).status).toBe(409);
  });

  it('shows the shopper the rule on the product page', async () => {
    const p = await makeProduct();
    await db.query(`UPDATE products SET return_window_days = 14 WHERE productid = $1`, [p.productid]);
    expect((await api.get(`/api/product/${p.productid}`)).body.data).toMatchObject({ finalsale: false, returndays: 14 });
    await db.query(`UPDATE products SET final_sale = true WHERE productid = $1`, [p.productid]);
    expect((await api.get(`/api/product/${p.productid}`)).body.data).toMatchObject({ finalsale: true, returndays: 0 });
  });
});

describe('email retries', () => {
  const order = { orderid: 7, username: 'Ada', email: 'ada@test.local', total: 10, status: 'Confirmed', items: [{ title: 'W', quantity: 1, unit_price: 10 }] };
  let fails = true; const sent: string[] = [];
  beforeEach(() => {
    fails = true; sent.length = 0;
    setTransport({ sendMail: async (m: any) => { if (fails) throw new Error('ECONNREFUSED'); sent.push(m.to); } } as any);
  });

  it('keeps a failed order email so it can be resent, and marks it sent afterwards', async () => {
    expect(await sendTemplate('order_confirmation', order)).toBe('failed');
    const row = (await db.query(`SELECT emailid, status, attempts, next_retry_at, payload IS NOT NULL AS has FROM email_log`)).rows[0];
    expect(row).toMatchObject({ status: 'failed', attempts: 1, has: true });
    expect(row.next_retry_at).not.toBeNull();
    expect(await resendEmail(row.emailid)).toBe('failed');
    expect((await db.query(`SELECT attempts FROM email_log`)).rows[0].attempts).toBe(2);
    fails = false;
    expect(await resendEmail(row.emailid)).toBe('sent');
    expect((await db.query(`SELECT status, error, next_retry_at, attempts FROM email_log`)).rows[0]).toMatchObject({ status: 'sent', error: null, next_retry_at: null, attempts: 3 });
    expect(sent).toEqual(['ada@test.local']);
    expect(await resendEmail(row.emailid)).toBe('unavailable'); // never send twice
  });

  it('retries on its own only once the wait is over, and gives up after five tries', async () => {
    await sendTemplate('order_confirmation', order);
    fails = false;
    expect(await retryFailedEmails()).toBe(0); // 15 minutes have not passed
    await db.query(`UPDATE email_log SET next_retry_at = now() - interval '1 minute'`);
    expect(await retryFailedEmails()).toBe(1);
    expect((await emailsSent())[0].status).toBe('sent');

    fails = true;
    await db.query(`DELETE FROM email_log`);
    await sendTemplate('order_confirmation', order);
    for (let i = 0; i < 6; i++) {
      await db.query(`UPDATE email_log SET next_retry_at = now() - interval '1 minute' WHERE next_retry_at IS NOT NULL`);
      await retryFailedEmails();
    }
    expect((await db.query(`SELECT status, attempts, next_retry_at FROM email_log`)).rows[0]).toMatchObject({ status: 'failed', attempts: 5, next_retry_at: null });
  });

  it('lets an admin resend from the log and refuses what cannot be resent', async () => {
    const admin = await makeUser('admin');
    await sendTemplate('order_confirmation', order);
    const id = (await db.query(`SELECT emailid FROM email_log`)).rows[0].emailid;
    expect((await api.post(`/api/admin/email-log/${id}/resend`, {}, admin.token)).status).toBe(502);
    fails = false;
    expect((await api.post(`/api/admin/email-log/${id}/resend`, {}, admin.token)).status).toBe(200);
    expect((await api.post(`/api/admin/email-log/${id}/resend`, {}, admin.token)).status).toBe(409);
    const list = await api.get('/api/admin/email-log', admin.token);
    expect(list.body.emails[0]).toMatchObject({ status: 'sent', can_resend: true });
    await flushEmails();
  });
});

describe('search', () => {
  it('suggests products while typing and ignores one-letter or wildcard queries', async () => {
    const p = await makeProduct();
    await db.query(`UPDATE products SET title = 'TEST Zorblax Speaker' WHERE productid = $1`, [p.productid]);
    const s = await api.get('/api/search/suggest?q=zorb');
    expect(s.body.suggestions.map((x: any) => x.productid)).toEqual([p.productid]);
    expect(s.body.suggestions[0].imglink).toBe('/x.png');
    expect((await api.get('/api/search/suggest?q=z')).body.suggestions).toEqual([]);
    expect((await api.get('/api/search/suggest?q=%25%25')).body.suggestions).toEqual([]);
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [p.productid]);
    expect((await api.get('/api/search/suggest?q=zorb')).body.suggestions).toEqual([]);
  });

  it('records searches and reports the ones that found nothing', async () => {
    const admin = await makeUser('admin');
    await api.get('/api/search/product/unobtainium-gizmo');
    await api.get('/api/search/product/unobtainium-gizmo');
    await api.get('/api/search/product/another-miss');
    await new Promise(r => setTimeout(r, 100));
    const r = await api.get('/api/admin/search-insights', admin.token);
    expect(r.status).toBe(200);
    expect(r.body.noResults[0]).toMatchObject({ term: 'unobtainium gizmo', searches: 2 });
    expect(r.body.empty).toBeGreaterThanOrEqual(3);
    expect((await api.get('/api/admin/search-insights', (await makeUser()).token)).status).toBe(403);
  });
});

describe('newsletter', () => {
  it('subscribes once, answers the same for repeats, and unsubscribes from the emailed link', async () => {
    const email = `news${Date.now()}@test.local`;
    expect((await api.post('/api/newsletter/subscribe', { email })).status).toBe(200);
    expect((await api.post('/api/newsletter/subscribe', { email: email.toUpperCase() })).status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0].n).toBe(1);
    expect((await api.post('/api/newsletter/subscribe', { email: 'not-an-email' })).status).toBe(400);

    const { signNewsletterToken } = await import('../lib/auth');
    expect((await api.post('/api/newsletter/unsubscribe', { token: 'x'.repeat(30) })).status).toBe(400);
    expect((await api.post('/api/newsletter/unsubscribe', { token: signNewsletterToken(email) })).status).toBe(200);
    expect((await db.query(`SELECT unsubscribed_at FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0].unsubscribed_at).not.toBeNull();
    // Joining again switches it back on.
    await api.post('/api/newsletter/subscribe', { email });
    expect((await db.query(`SELECT unsubscribed_at FROM newsletter_subscribers WHERE lower(email) = $1`, [email])).rows[0].unsubscribed_at).toBeNull();
  });
});
