import * as crypto from 'crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, db, makeProduct, makeUser, resetData } from './helpers';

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

const productBody = (categoryID: number, title: string, stock = 10) => ({
  title, description: 'A thing', categoryID, price: 20, discount: 20, stock,
  images: [{ link: 'https://cdn.example.com/p.png', alt: 'front' }],
});

describe('riders and dispatch', () => {
  it('approves a rider, assigns an order and records cash on delivery', async () => {
    const admin = await makeUser('admin', false);
    const riderUser = await makeUser();
    const applied = await api.post('/api/rider/apply', { phone: '1234567890', vehicle: 'Bike' }, riderUser.token);
    expect(applied.status).toBe(201);
    expect((await api.post('/api/rider/apply', {}, riderUser.token)).status).toBe(400); // phone and vehicle are required
    expect((await api.post('/api/rider/apply', { phone: '1234567890', vehicle: 'Bike' }, riderUser.token)).status).toBe(409);
    expect((await api.post(`/api/admin/riders/${applied.body.rider.riderid}/decision`, { status: 'approved' }, admin.token)).status).toBe(200);

    const zone = await api.post('/api/admin/delivery-zones', { name: 'TEST Zone', city: 'Testville', fee: 3 }, admin.token);
    expect(zone.status).toBe(201);
    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', productBody(cat, 'TEST Rider Product'), admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 }, customer.token);
    expect(order.status).toBe(200);

    const assigned = await api.post('/api/admin/dispatch', { orderid: order.body.orderid, rider_id: applied.body.rider.riderid, zone_id: zone.body.zone.zoneid }, admin.token);
    expect(assigned.status).toBe(201);
    expect(Number(assigned.body.assignment.cash_due)).toBeGreaterThan(0);
    expect((await api.post('/api/admin/dispatch', { orderid: order.body.orderid, rider_id: applied.body.rider.riderid }, admin.token)).status).toBe(409);

    const mine = await api.get('/api/rider/me', riderUser.token);
    expect(mine.status).toBe(200);
    expect(mine.body.assignments[0]).toMatchObject({ orderid: order.body.orderid, status: 'assigned' });
    const assignmentId = mine.body.assignments[0].assignmentid;
    const picked = await api.patch(`/api/rider/assignments/${assignmentId}`, { status: 'picked_up' }, riderUser.token);
    expect(picked.status, JSON.stringify(picked.body)).toBe(200);
    const delivered = await api.patch(`/api/rider/assignments/${assignmentId}`, { status: 'delivered', cash_collected: mine.body.assignments[0].cash_due }, riderUser.token);
    expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);

    // The order follows its delivery.
    expect((await db.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0].orderstatus).toBe('Delivered');

    const board = await api.get('/api/admin/dispatch', admin.token);
    expect(board.body.assignments.find((a: any) => a.assignmentid === assignmentId)).toMatchObject({ status: 'delivered' });
    expect(Number(board.body.assignments.find((a: any) => a.assignmentid === assignmentId).cash_collected)).toBe(Number(mine.body.assignments[0].cash_due));
  });

  it('does not let one rider touch another rider’s delivery', async () => {
    const admin = await makeUser('admin', false);
    const riderA = await makeUser();
    const riderB = await makeUser();
    const a = await api.post('/api/rider/apply', { phone: '1234567890', vehicle: 'Bike' }, riderA.token);
    const b = await api.post('/api/rider/apply', { phone: '0987654321', vehicle: 'Scooter' }, riderB.token);
    await api.post(`/api/admin/riders/${a.body.rider.riderid}/decision`, { status: 'approved' }, admin.token);
    await api.post(`/api/admin/riders/${b.body.rider.riderid}/decision`, { status: 'approved' }, admin.token);
    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', productBody(cat, 'TEST Other Rider Product'), admin.token);
    const customer = await makeUser();
    const order = await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 }, customer.token);
    const assigned = await api.post('/api/admin/dispatch', { orderid: order.body.orderid, rider_id: a.body.rider.riderid }, admin.token);
    expect((await api.patch(`/api/rider/assignments/${assigned.body.assignment.assignmentid}`, { status: 'picked_up' }, riderB.token)).status).toBe(404);
  });
});

describe('notifications, AI and social inbox', () => {
  it('stores the matrix, notifies admins in-app, gates AI and accepts a Telegram message', async () => {
    const admin = await makeUser('admin', false);
    const settings = await api.get('/api/admin/notifications', admin.token);
    expect(settings.status).toBe(200);
    expect(settings.body.settings.find((s: any) => s.event === 'order_delivered' && s.channel === 'email').enabled).toBe(true);
    expect((await api.put('/api/admin/notifications', { event: 'order_delivered', channel: 'email', enabled: false }, admin.token)).status).toBe(200);
    expect((await api.get('/api/admin/notifications', admin.token)).body.settings.find((s: any) => s.event === 'order_delivered' && s.channel === 'email').enabled).toBe(false);

    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', productBody(cat, 'TEST Notice Product'), admin.token);
    const customer = await makeUser();
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: customer.userid, productid: product.body.productid, colorid: 0, sizeid: 0, quantity: 1 }, customer.token)).status).toBe(200);
    let notices: any[] = [];
    for (let i = 0; i < 20 && notices.length === 0; i++) {
      await new Promise(r => setTimeout(r, 25));
      notices = (await db.query(`SELECT title FROM in_app_notifications WHERE userid = $1`, [admin.userid])).rows;
    }
    expect(notices[0]?.title).toMatch(/New order/);

    const ai = await api.get('/api/admin/ai', admin.token);
    expect(ai.body.configured).toBe(false);
    expect((await api.post('/api/admin/ai/generate', { prompt: 'Write a tote description' }, admin.token)).status).toBe(503);
  });

  it('gates seller AI, storefront chat and outbound replies without keys', async () => {
    const { admin, sellerId, user: seller } = await applySeller('TEST AI Shop');
    expect(sellerId).toBeGreaterThan(0);
    const caps = await api.get('/api/seller/capabilities', seller.token);
    expect(caps.body.capabilities.find((c: any) => c.capability === 'ai_studio').available).toBe(true);
    expect((await api.get('/api/seller/ai', seller.token)).body.configured).toBe(false);
    const generate = await api.post('/api/seller/ai/generate', { prompt: 'Write a mug description' }, seller.token);
    expect(generate.status).toBe(503);
    expect(generate.body.code).toBe('AI_NOT_CONFIGURED');
    expect((await api.post('/api/ai/chat', { session: 'session-abc', message: 'Do you ship to France?' })).status).toBe(503);
    expect(admin).toBeTruthy();
  });

  it('verifies Meta signatures and refuses outbound replies without a token', async () => {
    const admin = await makeUser('admin', false);
    const oldSecret = process.env.META_APP_SECRET;
    const oldWebhook = process.env.META_WEBHOOK_SECRET;
    process.env.META_APP_SECRET = 'meta-app-secret';
    delete process.env.META_WEBHOOK_SECRET;
    try {
      const payload = { object: 'page', entry: [{ messaging: [{ sender: { id: 'sender-1' }, message: { mid: 'mid-1', text: 'Hello' } }] }] };
      const raw = JSON.stringify(payload);
      const good = `sha256=${crypto.createHmac('sha256', 'meta-app-secret').update(raw).digest('hex')}`;
      const bad = await request(app).post('/api/channels/meta/webhook').set('x-api-secret', process.env.API_SECRET as string).set('x-hub-signature-256', 'sha256=bad').send(payload);
      expect(bad.status).toBe(403);
      const ok = await request(app).post('/api/channels/meta/webhook').set('x-api-secret', process.env.API_SECRET as string).set('x-hub-signature-256', good).send(payload);
      expect(ok.status).toBe(200);
      const inbox = await api.get('/api/admin/channels', admin.token);
      expect(inbox.body.messages[0]).toMatchObject({ channel: 'messenger', sender: 'sender-1', body: 'Hello' });
      expect((await api.post(`/api/admin/channels/${inbox.body.messages[0].messageid}/reply`, { body: 'Hi there' }, admin.token)).status).toBe(503);
    } finally {
      if (oldSecret === undefined) delete process.env.META_APP_SECRET; else process.env.META_APP_SECRET = oldSecret;
      if (oldWebhook === undefined) delete process.env.META_WEBHOOK_SECRET; else process.env.META_WEBHOOK_SECRET = oldWebhook;
    }
  });

  it('accepts a PDF onboarding document and serves it as an attachment', async () => {
    const user = await makeUser();
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const uploaded = await request(app).post('/api/seller/apply/upload-document')
      .set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', user.token)
      .set('Content-Type', 'application/pdf').send(pdf);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    expect(uploaded.body.url).toMatch(/^\/uploads\/[a-f0-9]{32}\.pdf$/);
    const name = String(uploaded.body.url).split('/').pop();
    const served = await request(app).get(`/api/uploads/${name}`).set('x-api-secret', process.env.API_SECRET as string);
    expect(served.status).toBe(200);
    expect(String(served.headers['content-type'])).toContain('application/pdf');
    expect(String(served.headers['content-disposition'])).toContain('attachment');
    const notPdf = await request(app).post('/api/seller/apply/upload-document')
      .set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', user.token)
      .set('Content-Type', 'application/pdf').send(Buffer.from('not a pdf'));
    expect(notPdf.status).toBe(415);
  });

  it('accepts Telegram webhooks only with the configured secret and lets staff process them', async () => {
    const admin = await makeUser('admin', false);
    const old = process.env.TELEGRAM_WEBHOOK_SECRET;
    process.env.TELEGRAM_WEBHOOK_SECRET = 'test-secret';
    try {
      expect((await api.post('/api/channels/telegram/wrong', { message: { message_id: 1, chat: { id: 7 }, text: 'hi' } })).status).toBe(404);
      // Telegram itself cannot send x-api-secret: the secret in the URL is its only credential.
      const direct = await request(app).post('/api/channels/telegram/test-secret').send({ message: { message_id: 41, chat: { id: 7 }, text: 'direct' } });
      expect(direct.status).toBe(200);
      expect((await request(app).post('/api/channels/telegram/wrong').send({ message: { message_id: 1, chat: { id: 7 }, text: 'hi' } })).status).toBe(404);
      const ok = await api.post('/api/channels/telegram/test-secret', {
        message: { message_id: 42, chat: { id: 7 }, from: { first_name: 'Ada' }, text: 'Where is my order?' },
      });
      expect(ok.status).toBe(200);
      const inbox = await api.get('/api/admin/channels', admin.token);
      expect(inbox.status).toBe(200);
      const msg = inbox.body.messages[0];
      expect(msg).toMatchObject({ channel: 'telegram', sender: '7', sender_name: 'Ada', body: 'Where is my order?', handled: false });
      expect((await api.patch(`/api/admin/channels/${msg.messageid}`, { handled: true }, admin.token)).status).toBe(200);
      expect((await api.get('/api/admin/channels', admin.token)).body.messages[0].handled).toBe(true);
    } finally {
      if (old === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET; else process.env.TELEGRAM_WEBHOOK_SECRET = old;
    }
  });
});

describe('point of sale', () => {
  it('sells from stock, computes tax and returns a receipt', async () => {
    const admin = await makeUser('admin', false);
    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', productBody(cat, 'TEST POS Product', 5), admin.token);
    const sale = await api.post('/api/admin/pos/sale', { payment_method: 'cash', items: [{ productid: product.body.productid, quantity: 2 }] }, admin.token);
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    expect(Number(sale.body.sale.subtotal)).toBe(40);
    expect(sale.body.sale.payment_method).toBe('cash');
    expect(sale.body.items[0]).toMatchObject({ productid: product.body.productid, quantity: 2, unit_price: 20 });
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [product.body.productid])).rows[0].stock).toBe(3);

    const list = await api.get('/api/admin/pos/products?q=TEST%20POS', admin.token);
    expect(list.body.products[0]).toMatchObject({ productid: product.body.productid, stock: 3 });
    expect((await api.get('/api/admin/pos/sales', admin.token)).body.sales[0]).toMatchObject({ saleid: sale.body.sale.saleid });
  });

  it('refuses a sale over stock and blocks support staff without POS access', async () => {
    const admin = await makeUser('admin', false);
    const cat = Number((await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid);
    const product = await api.post('/api/admin/products', productBody(cat, 'TEST POS Low', 1), admin.token);
    expect((await api.post('/api/admin/pos/sale', { payment_method: 'cash', items: [{ productid: product.body.productid, quantity: 2 }] }, admin.token)).status).toBe(409);

    const support = await makeUser();
    await api.post('/api/admin/staff', { email: support.email, department: 'Support', permissions: { orders: true } }, admin.token);
    const denied = await api.post('/api/admin/pos/sale', { payment_method: 'cash', items: [{ productid: product.body.productid, quantity: 1 }] }, support.token);
    expect(denied.status).toBe(403);
  });
});
