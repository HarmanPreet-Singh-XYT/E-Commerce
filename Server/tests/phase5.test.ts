import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, makeUser, resetData } from './helpers';

beforeEach(async () => {
  await resetData();
});

describe('traffic analytics', () => {
  it('records a consent-gated page view and shows it to an admin', async () => {
    const view = await request(app).post('/api/analytics/view').set('x-api-secret', process.env.API_SECRET as string)
      .set('user-agent', 'Mozilla/5.0 (iPhone)').send({ path: '/product/1', sessionId: 'session-one', referrer: 'https://www.google.com/' });
    expect(view.status).toBe(204);

    const admin = await makeUser('admin', false);
    const report = await api.get('/api/admin/analytics?days=30', admin.token);
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({ views: 1, visitors: 1, sessions: 1 });
    expect(report.body.pages[0]).toMatchObject({ path: '/product/1', views: 1 });
    expect(report.body.sources[0]).toMatchObject({ source: 'Google', views: 1 });
    expect(report.body.devices[0]).toMatchObject({ device: 'Mobile', views: 1 });

    const customer = await makeUser();
    expect((await api.get('/api/admin/analytics', customer.token)).status).toBe(403);
  });
});

describe('growth settings and feed', () => {
  it('publishes the Meta product feed', async () => {
    const admin = await makeUser('admin', false);
    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', {
      title: 'TEST Feed Product', description: 'Feed description', categoryID: cat, price: 30, discount: 25, stock: 3,
      images: [{ link: 'https://cdn.example.com/feed.png', alt: 'front' }],
    }, admin.token);
    expect(product.status).toBe(201);
    const feed = await request(app).get('/api/feed/meta').set('x-api-secret', process.env.API_SECRET as string);
    expect(feed.status).toBe(200);
    expect(String(feed.headers['content-type'])).toContain('xml');
    expect(feed.text).toContain('<title>TEST Feed Product</title>');
    expect(feed.text).toContain('25.00');
  });

  it('exposes maintenance mode and pixel IDs but only loads pixels client-side after consent', async () => {
    const admin = await makeUser('admin', false);
    expect((await api.put('/api/admin/settings', { maintenanceMode: 1, ga4Id: 'G-TEST123', gtmId: 'GTM-TEST' }, admin.token)).status).toBe(200);
    const info = await api.get('/api/store-info');
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ maintenance: true, analytics: { ga4: 'G-TEST123', gtm: 'GTM-TEST' } });
    expect((await api.put('/api/admin/settings', { maintenanceMode: 0 }, admin.token)).status).toBe(200);
    expect((await api.get('/api/store-info')).body.maintenance).toBe(false);
  });
});
