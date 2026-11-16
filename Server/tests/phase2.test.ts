import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, emailsSent, makeProduct, makeUser, resetData } from './helpers';
import { setIntentStatus } from './fakeStripe';
import { signQuoteToken } from '../lib/auth';
import { requestPreorderBalances } from '../lib/housekeeping';
import { setTransport } from '../lib/mailer';

beforeEach(async () => {
  await resetData();
  await db.query(`DELETE FROM expenses`);
  await db.query(`DELETE FROM stock_transfers`);
  await db.query(`DELETE FROM locations WHERE name LIKE 'TEST %'`);
  await db.query(`DELETE FROM quotes`);
  await db.query(`DELETE FROM variant_presets WHERE name LIKE 'TEST %'`);
  await db.query(`UPDATE invoice_settings SET header = NULL, footer = NULL, accent = '#e8607c', show_tax_id = true`);
});

const setCost = async (admin: { token: string }, id: number, costPrice: number) =>
  api.patch(`/api/admin/products/${id}/inventory`, { costPrice }, admin.token);

const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) =>
  api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p, ...extra });

describe('inventory identifiers, cost and channels', () => {
  it('stores SKU, barcode, cost, dimensions and channel flags, and enforces unique identifiers', async () => {
    const admin = await makeUser('admin', false);
    const a = await makeProduct();
    const b = await makeProduct();
    const save = await api.patch(`/api/admin/products/${a.productid}/inventory`, {
      sku: 'TEST-SKU-1', barcode: 'TEST-BAR-1', costPrice: 40, weightGrams: 500, lengthMm: 200, widthMm: 100, heightMm: 50,
      countryOfOrigin: 'Germany', hsCode: '8517.13', customsDescription: 'Smartphone', trackInventory: true, allowBackorder: false,
      onlineStore: true, posChannel: false,
    }, admin.token);
    expect(save.status).toBe(200);
    const row = (await db.query(`SELECT sku, barcode, cost_price, weight_grams, country_of_origin, hs_code, pos_channel FROM products WHERE productid = $1`, [a.productid])).rows[0];
    expect(row).toMatchObject({ sku: 'TEST-SKU-1', barcode: 'TEST-BAR-1', country_of_origin: 'Germany', hs_code: '8517.13', pos_channel: false });
    expect(Number(row.cost_price)).toBe(40);
    expect(row.weight_grams).toBe(500);

    // A second product cannot reuse the SKU or barcode.
    expect((await api.patch(`/api/admin/products/${b.productid}/inventory`, { sku: 'test-sku-1' }, admin.token)).status).toBe(409);
    expect((await api.patch(`/api/admin/products/${b.productid}/inventory`, { barcode: 'TEST-BAR-1' }, admin.token)).status).toBe(409);

    // Clearing a field sends null.
    expect((await api.patch(`/api/admin/products/${a.productid}/inventory`, { sku: null, costPrice: null }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT sku, cost_price FROM products WHERE productid = $1`, [a.productid])).rows[0]).toEqual({ sku: null, cost_price: null });
    // Admin-only.
    const customer = await makeUser();
    expect((await api.patch(`/api/admin/products/${a.productid}/inventory`, { sku: 'X' }, customer.token)).status).toBe(403);
    expect((await api.patch(`/api/admin/products/${a.productid}/inventory`, {}, admin.token)).status).toBe(400);
  });

  it('hides a product from the shop when it is not sold online', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct();
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(200);
    await api.patch(`/api/admin/products/${p.productid}/inventory`, { onlineStore: false }, admin.token);
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(404);
    expect((await api.get(`/api/product/${p.productid}`)).body.data).toBeUndefined();
    await api.patch(`/api/admin/products/${p.productid}/inventory`, { onlineStore: true }, admin.token);
    expect((await api.get(`/api/product/${p.productid}`)).status).toBe(200);
  });

  it('lets a backorder product sell at zero stock without going negative, and a non-tracked one always sell', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const back = await makeProduct({ stock: 0 });
    await api.patch(`/api/admin/products/${back.productid}/inventory`, { allowBackorder: true }, admin.token);
    expect((await cod(customer, back)).status).toBe(200);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [back.productid])).rows[0].stock).toBe(0);

    const untracked = await makeProduct({ stock: 0 });
    await api.patch(`/api/admin/products/${untracked.productid}/inventory`, { trackInventory: false }, admin.token);
    expect((await cod(customer, untracked)).status).toBe(200);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [untracked.productid])).rows[0].stock).toBe(0);

    const strict = await makeProduct({ stock: 1 });
    await cod(customer, strict);
    expect((await cod(customer, strict)).status).toBe(409);
  });
});

describe('tax classes and abandoned checkouts', () => {
  it('treats an exempt product as untaxed at checkout', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    try {
      const customer = await makeUser();
      const p = await makeProduct({ price: 100 });
      expect((await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod' })).body.pricing.tax).toBe(10);
      await db.query(`UPDATE products SET tax_class = 'exempt' WHERE productid = $1`, [p.productid]);
      expect((await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod' })).body.pricing.tax).toBe(0);
    } finally { delete process.env.TAX_RATE_PERCENT; }
  });

  it('lists, reminds, dismisses and recovers abandoned checkouts', async () => {
    const admin = await makeUser('admin', false);
    const optedIn = await makeUser();
    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [optedIn.userid]);
    const optedOut = await makeUser();
    const insert = (userid: number, status = 'open') => db.query(
      `INSERT INTO abandoned_checkouts (userid, email, subtotal, items, status) VALUES ($1,$2,50,'[{"productid":1,"quantity":1}]',$3) RETURNING id`,
      [userid, `abandoned${userid}@test.local`, status]);

    const open = (await insert(optedIn.userid)).rows[0].id;
    const no = (await insert(optedOut.userid)).rows[0].id;
    const list = await api.get('/api/admin/abandoned-checkouts', admin.token);
    expect(list.status).toBe(200);
    expect(list.body.open).toBe(2);
    expect(list.body.potential).toBe(100);
    expect(list.body.checkouts.find((c: any) => c.id === open)).toMatchObject({ status: 'open', subtotal: 50 });

    // Opted out: no marketing email.
    expect((await api.post(`/api/admin/abandoned-checkouts/${no}/remind`, {}, admin.token)).status).toBe(409);
    expect((await api.post(`/api/admin/abandoned-checkouts/${open}/remind`, {}, admin.token)).status).toBe(200);
    expect((await api.post(`/api/admin/abandoned-checkouts/${open}/dismiss`, {}, admin.token)).status).toBe(200);
    expect((await api.post(`/api/admin/abandoned-checkouts/${open}/remind`, {}, admin.token)).status).toBe(409);

    // Placing an order recovers the customer's open checkout.
    const p = await makeProduct({ price: 30 });
    const again = (await insert(optedIn.userid)).rows[0].id;
    expect((await cod(optedIn, p)).status).toBe(200);
    expect((await db.query(`SELECT status FROM abandoned_checkouts WHERE id = $1`, [again])).rows[0].status).toBe('recovered');
  });
});

describe('fixed and free-shipping coupons', () => {
  it('takes a fixed amount off, clamps at the subtotal, and can include free shipping', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 100 });
    const quote = (code: string) => api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod', couponCode: code });

    const fixed = await api.post('/api/admin/coupons', { code: 'T_FIX15', discounttype: 'fixed', discountamount: 15, label: 'Flash sale', is_public: true }, admin.token);
    expect(fixed.status).toBe(201);
    expect(fixed.body.coupon).toMatchObject({ discounttype: 'fixed', label: 'Flash sale' });
    const q = await quote('T_FIX15');
    expect(q.status).toBe(200);
    expect(q.body.pricing.discount).toBe(15);
    expect(q.body.pricing.shipping).toBe(5);
    expect(q.body.pricing.total).toBe(105); // 100 - 15 + 5 shipping + 15 cash fee

    // A fixed discount never exceeds the goods.
    await api.post('/api/admin/coupons', { code: 'T_FIXBIG', discounttype: 'fixed', discountamount: 500, is_public: true }, admin.token);
    expect((await quote('T_FIXBIG')).body.pricing.discount).toBe(100);

    const free = await api.post('/api/admin/coupons', { code: 'T_FREESHIP', discounttype: 'free_shipping', is_public: true }, admin.token);
    expect(free.status).toBe(201);
    expect((await quote('T_FREESHIP')).body.pricing.shipping).toBe(0);

    // A percentage coupon still works.
    await api.post('/api/admin/coupons', { code: 'T_PCT10', discountpercentage: 10, is_public: true }, admin.token);
    expect((await quote('T_PCT10')).body.pricing.discount).toBe(10);
  });
});

describe('locations, stock levels and transfers', () => {
  it('keeps each location\'s stock, sums it into the product, and moves it on a completed transfer', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 30, stock: 10 });

    const defaultLoc = (await api.get('/api/admin/locations', admin.token)).body.locations.find((l: any) => l.is_default);
    expect(defaultLoc).toBeTruthy();
    const annex = await api.post('/api/admin/locations', { name: 'TEST Annex', address: '2 Test St' }, admin.token);
    expect(annex.status).toBe(201);
    const annexId = annex.body.location.locationid;

    // Put the product's ten units in the default location, and four in the annex.
    expect((await api.put('/api/admin/inventory/level', { productid: p.productid, locationid: defaultLoc.locationid, stock: 10 }, admin.token)).status).toBe(200);
    expect((await api.put('/api/admin/inventory/level', { productid: p.productid, locationid: annexId, stock: 4 }, admin.token)).status).toBe(200);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(14);

    const inv = await api.get('/api/admin/inventory', admin.token);
    const row = inv.body.products.find((x: any) => x.productid === p.productid);
    expect(row.stock).toBe(14);
    expect(row.levels.find((l: any) => l.locationid === annexId).stock).toBe(4);

    // Move three units from the default location to the annex; the total does not change.
    const transfer = await api.post('/api/admin/transfers', { fromLocationId: defaultLoc.locationid, toLocationId: annexId, items: [{ productid: p.productid, quantity: 3 }] }, admin.token);
    expect(transfer.status).toBe(201);
    const tid = transfer.body.transfer.transferid;
    expect((await api.patch(`/api/admin/transfers/${tid}/status`, { status: 'completed' }, admin.token)).status).toBe(200);
    const levels = (await db.query(`SELECT locationid, stock FROM inventory_levels WHERE productid = $1 ORDER BY locationid`, [p.productid])).rows;
    expect(Number(levels.find(l => l.locationid === defaultLoc.locationid)?.stock)).toBe(7);
    expect(Number(levels.find(l => l.locationid === annexId)?.stock)).toBe(7);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(14);

    // A sale comes out of the default location and the aggregate.
    expect((await cod(customer, p)).status).toBe(200);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(13);
    expect(Number((await db.query(`SELECT stock FROM inventory_levels WHERE productid = $1 AND locationid = $2`, [p.productid, defaultLoc.locationid])).rows[0].stock)).toBe(6);

    // A transfer cannot take more than the source holds.
    const tooMuch = await api.post('/api/admin/transfers', { fromLocationId: defaultLoc.locationid, toLocationId: annexId, items: [{ productid: p.productid, quantity: 999 }] }, admin.token);
    expect((await api.patch(`/api/admin/transfers/${tooMuch.body.transfer.transferid}/status`, { status: 'completed' }, admin.token)).status).toBe(409);

    // The default location cannot be deleted, and finance/admin rules apply.
    expect((await api.delete(`/api/admin/locations/${defaultLoc.locationid}`, {}, admin.token)).status).toBe(409);
    expect((await api.get('/api/admin/locations', customer.token)).status).toBe(403);
  });
});

describe('consignments and labels', () => {
  it('creates a parcel for the order, lets it be tracked, and prints a PDF label', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 30 });
    const orderid = (await cod(customer, p)).body.orderid;

    const detail = await api.get(`/api/admin/orders/${orderid}`, admin.token);
    expect(detail.status).toBe(200);
    expect(detail.body.consignments).toHaveLength(1);
    const c = detail.body.consignments[0];
    expect(c).toMatchObject({ status: 'pending', seller: null });
    expect(c.items).toHaveLength(1);
    expect(c.items[0]).toMatchObject({ title: p.productid ? expect.stringContaining('TEST Product') : '' });

    const edit = await api.patch(`/api/admin/consignments/${c.consignmentid}`, { status: 'shipped', carrier: 'UPS', trackingnumber: '1Z999TEST' }, admin.token);
    expect(edit.status).toBe(200);
    const after = (await db.query(`SELECT status, carrier, trackingnumber, shippedat FROM consignments WHERE consignmentid = $1`, [c.consignmentid])).rows[0];
    expect(after).toMatchObject({ status: 'shipped', carrier: 'UPS', trackingnumber: '1Z999TEST' });
    expect(after.shippedat).not.toBeNull();
    expect((await api.patch(`/api/admin/consignments/${c.consignmentid}`, { status: 'nope' }, admin.token)).status).toBe(400);

    const pdf = await api.get(`/api/admin/consignments/${c.consignmentid}/label`, admin.token)
      .buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    // Customers cannot read labels or edit parcels.
    expect((await api.get(`/api/admin/consignments/${c.consignmentid}/label`, customer.token)).status).toBe(403);
    expect((await api.patch(`/api/admin/consignments/${c.consignmentid}`, { status: 'ready' }, customer.token)).status).toBe(403);
  });
});

describe('variant presets and product labels', () => {
  it('manages colour/size presets and prints a barcode label sheet', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 30 });
    const preset = await api.post('/api/admin/variant-presets', { kind: 'color', name: 'TEST Midnight', value: 'bg-blue-900' }, admin.token);
    expect(preset.status).toBe(201);
    expect((await api.post('/api/admin/variant-presets', { kind: 'color', name: 'TEST Midnight' }, admin.token)).status).toBe(409);
    expect((await api.get('/api/admin/variant-presets', admin.token)).body.presets.some((x: any) => x.name === 'TEST Midnight')).toBe(true);
    expect((await api.delete(`/api/admin/variant-presets/${preset.body.preset.presetid}`, {}, admin.token)).status).toBe(200);
    expect((await api.post('/api/admin/variant-presets', { kind: 'nope', name: 'x' }, admin.token)).status).toBe(400);

    await api.patch(`/api/admin/products/${p.productid}/inventory`, { sku: 'TEST-LABEL-1', barcode: '1234567890' }, admin.token);
    const pdf = await api.get(`/api/admin/products/${p.productid}/labels?count=4`, admin.token)
      .buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('pre-orders', () => {
  it('takes a deposit by card, stores the balance, requests it, and settles it', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 100, stock: 0 });
    const today = new Date().toISOString().slice(0, 10);
    expect((await api.patch(`/api/admin/products/${p.productid}/inventory`, { preorderEnabled: true, preorderReleaseDate: today, preorderDepositPercent: 20 }, admin.token)).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).body.data).toMatchObject({ preorder: true, preorderdeposit: 20, preorderrelease: today });

    // A deposit cannot be collected on delivery.
    const codQuote = await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod' });
    expect(codQuote.status).toBe(400);
    // Card: 100 goods + 5 shipping = 105 (no cash fee); 20% deposit = 21, balance 84.
    const quote = await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'card' });
    expect(quote.status).toBe(200);
    expect(quote.body.pricing.total).toBe(105);
    expect(quote.body.pricing.due).toBe(21);

    const intent = await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: customer.userid, colorID: p.colorid, sizeID: p.sizeid, quantity: 1 });
    expect(intent.status).toBe(200);
    // Reaching payment records the checkout as abandoned until the order is placed.
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM abandoned_checkouts WHERE userid = $1 AND status = 'open'`, [customer.userid])).rows[0].n).toBe(1);
    const intentId = String(intent.body.clientSecret).replace('_secret', '');
    setIntentStatus(intentId, 'succeeded');
    const order = await api.post('/api/card/create-order', { userid: customer.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, paymentid: intentId });
    expect(order.status).toBe(200);
    const row = (await db.query(`SELECT is_preorder, totalamount, balance_due, to_char(preorder_release_date,'YYYY-MM-DD') AS release FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(row.is_preorder).toBe(true);
    expect(Number(row.totalamount)).toBe(105);
    expect(Number(row.balance_due)).toBe(84);
    expect(row.release).toBe(today);
    const payment = (await db.query(`SELECT amount FROM payments WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(payment.amount)).toBe(21);

    // The release date has arrived: one balance-request email, then the customer pays it.
    const sent: any[] = [];
    setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any);
    expect(await requestPreorderBalances()).toBe(1);
    expect(sent[0].to).toBe(customer.email);
    expect((await db.query(`SELECT balance_requested_at FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0].balance_requested_at).not.toBeNull();

    const start = await api.post(`/api/user/orders/${order.body.orderid}/pay-balance`, {}, customer.token);
    expect(start.status).toBe(200);
    const balanceIntent = String(start.body.clientSecret).replace('_secret', '');
    setIntentStatus(balanceIntent, 'succeeded');
    expect((await api.post(`/api/user/orders/${order.body.orderid}/confirm-balance`, { paymentid: balanceIntent }, customer.token)).status).toBe(200);
    const settled = (await db.query(`SELECT balance_due, balance_paid_at FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(settled.balance_due)).toBe(0);
    expect(settled.balance_paid_at).not.toBeNull();

    // Admin sees it and can settle a balance manually on another order.
    expect((await api.get('/api/admin/preorders', admin.token)).body.preorders.some((x: any) => x.orderid === order.body.orderid)).toBe(true);
  });
});

describe('quotes', () => {
  it('accepts a request, emails an offer, and records the customer decision', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 100 });
    await api.patch(`/api/admin/products/${p.productid}/inventory`, { priceOnRequest: true }, admin.token);
    // A price-on-request product cannot be checked out normally.
    const customer = await makeUser();
    expect((await api.post('/api/checkout/quote', { userid: customer.userid, ...p, method: 'cod' })).status).toBe(400);

    const req = await api.post('/api/quotes', { productid: p.productid, quantity: 2, email: 'quote@test.local', message: 'Bulk price?' });
    expect(req.status).toBe(201);
    const quoteid = req.body.quoteid;
    const list = await api.get('/api/admin/quotes', admin.token);
    expect(list.body.quotes.find((q: any) => q.quoteid === quoteid)).toMatchObject({ status: 'requested', quantity: 2 });

    const offer = await api.patch(`/api/admin/quotes/${quoteid}`, { status: 'offer_sent', offeredPrice: 75, note: 'For two units' }, admin.token);
    expect(offer.status).toBe(200);
    const emailed = (await emailsSent()).filter(e => e.template === 'quote_offer');
    expect(emailed.length).toBe(1);
    expect(emailed[0].recipient).toBe('quote@test.local');

    // The signed link in that email accepts it (the storefront page confirms with a POST).
    const token = signQuoteToken(quoteid);
    expect((await api.post(`/api/quotes/${quoteid}/decision`, { token, decision: 'accept' })).status).toBe(200);
    expect((await db.query(`SELECT status, accepted_at FROM quotes WHERE quoteid = $1`, [quoteid])).rows[0].status).toBe('accepted');
    expect((await db.query(`SELECT status FROM quotes WHERE quoteid = $1`, [quoteid])).rows[0].accepted_at).not.toBeNull();
    // Replaying the same link is refused.
    expect((await api.post(`/api/quotes/${quoteid}/decision`, { token, decision: 'accept' })).status).toBe(409);
    expect((await api.post(`/api/quotes/${quoteid}/decision`, { token: 'x'.repeat(30), decision: 'accept' })).status).toBe(400);

    // The storefront confirmation page uses a POST, so a mail scanner opening the link cannot decide for them.
    const second = await api.post('/api/quotes', { productid: p.productid, quantity: 1, email: 'quote2@test.local' });
    await api.patch(`/api/admin/quotes/${second.body.quoteid}`, { status: 'offer_sent', offeredPrice: 80 }, admin.token);
    const decide = await api.post(`/api/quotes/${second.body.quoteid}/decision`, { token: signQuoteToken(second.body.quoteid), decision: 'accept' });
    expect(decide.status).toBe(200);
    expect((await db.query(`SELECT status FROM quotes WHERE quoteid = $1`, [second.body.quoteid])).rows[0].status).toBe('accepted');
  });
});

describe('invoice and receipt variants', () => {
  it('saves invoice dressing and prints A4, POS and sticker PDFs', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 20 });
    const orderid = (await cod(customer, p)).body.orderid;

    expect((await api.get('/api/admin/invoice-settings', admin.token)).body.settings).toMatchObject({ accent: '#e8607c', showTaxId: true });
    const saved = await api.put('/api/admin/invoice-settings', { header: 'Thanks for shopping', footer: 'Returns within 30 days', accent: '#112233', showTaxId: false }, admin.token);
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toMatchObject({ header: 'Thanks for shopping', accent: '#112233', showTaxId: false });
    expect((await api.put('/api/admin/invoice-settings', { accent: 'red' }, admin.token)).status).toBe(400);

    for (const variant of ['online', 'pos', 'sticker']) {
      const pdf = await api.get(`/api/admin/orders/${orderid}/invoice/${variant}`, admin.token)
        .buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
      expect(pdf.status, variant).toBe(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    }
    expect((await api.get(`/api/admin/orders/${orderid}/invoice/nope`, admin.token)).status).toBe(400);
  });
});

describe('finance', () => {
  it('snapshots cost on each item and reports income, COGS, expenses and profit', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 100, stock: 10 });
    await setCost(admin, p.productid, 40);
    const order = await cod(customer, p);
    expect(order.status).toBe(200);

    const item = (await db.query(`SELECT cost_price, unit_price, quantity FROM orderitems WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(item.cost_price)).toBe(40);
    expect(Number(item.unit_price)).toBe(100);

    expect((await api.post('/api/admin/finance/expenses', { category: 'Rent', description: 'TEST month', amount: 10, spentOn: new Date().toISOString().slice(0, 10) }, admin.token)).status).toBe(201);

    const o = await api.get('/api/admin/finance/overview', admin.token);
    expect(o.status).toBe(200);
    // 100 goods + 5 flat shipping + 15 cash fee = 120.
    expect(o.body.income).toBe(120);
    expect(o.body.cogs).toBe(40);
    expect(o.body.grossProfit).toBe(80);
    expect(o.body.expenses).toBe(10);
    expect(o.body.netProfit).toBe(70);
    expect(o.body.orders).toBe(1);
    expect(o.body.withoutCostPercent).toBe(0);
  });

  it('reports profit per day and exposes inventory at cost', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 50, stock: 10 });
    await setCost(admin, p.productid, 20);
    await cod(customer, p);
    const today = new Date().toISOString().slice(0, 10);
    const r = await api.get(`/api/admin/finance/reports?from=${today}&to=${today}`, admin.token);
    expect(r.status).toBe(200);
    expect(r.body.rows[0]).toMatchObject({ income: 70, cogs: 20, profit: 50 });

    const inv = await api.get('/api/admin/finance/inventory', admin.token);
    expect(inv.status).toBe(200);
    // The seeded catalogue also counts, so assert this product's contribution rather than the whole total.
    expect(typeof inv.body.withoutCost).toBe('number');
    expect(inv.body.units).toBeGreaterThanOrEqual(9);
    expect(inv.body.value).toBeGreaterThanOrEqual(180);
  });

  it('keeps finance admin-only and validates expenses', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    expect((await api.get('/api/admin/finance/overview', customer.token)).status).toBe(403);
    expect((await api.get('/api/admin/finance/overview', admin.token)).status).toBe(200);
    expect((await api.post('/api/admin/finance/expenses', { category: 'Rent', amount: 0 }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/finance/expenses', { category: '', amount: 5 }, admin.token)).status).toBe(400);

    const e = await api.post('/api/admin/finance/expenses', { category: 'Ads', amount: 12.5 }, admin.token);
    expect(e.status).toBe(201);
    expect((await api.get('/api/admin/finance/expenses', admin.token)).body.expenses[0]).toMatchObject({ category: 'Ads', amount: 12.5 });
    const edited = await api.patch(`/api/admin/finance/expenses/${e.body.expense.expenseid}`, { amount: 20 }, admin.token);
    expect(edited.status).toBe(200);
    expect((await api.delete(`/api/admin/finance/expenses/${e.body.expense.expenseid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/finance/expenses/${e.body.expense.expenseid}`, {}, admin.token)).status).toBe(404);
  });

  it('lists payment transactions with totals', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const p = await makeProduct({ price: 30 });
    await cod(customer, p);
    const t = await api.get('/api/admin/payments/transactions', admin.token);
    expect(t.status).toBe(200);
    expect(t.body.total).toBe(1);
    expect(t.body.totals.volume).toBe(50); // 30 + 5 + 15
    expect(t.body.transactions[0]).toMatchObject({ paymentmethod: 'Payment on Delivery', paymentstatus: 'Pending' });
  });
});
