import { beforeEach, describe, expect, it } from 'vitest';
import { loadInvoice } from '../lib/invoice';
import { prune, sendCartReminders } from '../lib/housekeeping';
import { setTransport } from '../lib/mailer';
import { addToCart, api, db, emailsSent, makeCoupon, makeProduct, makeUser, orderRow, resetData } from './helpers';

beforeEach(resetData);

const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, extra: object = {}) =>
  api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p, ...extra });

describe('shipping rates by destination', () => {
  const setCountry = (userid: number, country: string) => db.query(`UPDATE addresses SET country = $2 WHERE userid = $1`, [userid, country]);

  it('uses the rate for the delivery country, the * default, then the environment fallback', async () => {
    const admin = await makeUser('admin', false);
    const p = await makeProduct({ price: 100 });
    const quote = async (country: string) => {
      const u = await makeUser();
      await setCountry(u.userid, country);
      return (await api.post('/api/checkout/quote', { userid: u.userid, ...p, method: 'card' })).body.pricing.shipping;
    };
    expect(await quote('Japan')).toBe(5); // no rates configured: SHIPPING_FLAT fallback

    await api.post('/api/admin/shipping-rates', { country: '*', rate: 9, label: 'Worldwide' }, admin.token);
    await api.post('/api/admin/shipping-rates', { country: 'India', rate: 2, free_over: 150 }, admin.token);
    expect(await quote('Japan')).toBe(9);
    expect(await quote('india')).toBe(2); // case-insensitive
  });

  it('waives shipping at the free_over threshold for that country only', async () => {
    const admin = await makeUser('admin', false);
    await api.post('/api/admin/shipping-rates', { country: 'India', rate: 7, free_over: 60 }, admin.token);
    const cheap = await makeProduct({ price: 50 });
    const dear = await makeProduct({ price: 80 });
    const inIndia = await makeUser();
    await setCountry(inIndia.userid, 'India');
    const q = (u: { userid: number }, p: typeof cheap) => api.post('/api/checkout/quote', { userid: u.userid, ...p, method: 'card' });
    expect((await q(inIndia, cheap)).body.pricing.shipping).toBe(7);
    expect((await q(inIndia, dear)).body.pricing.shipping).toBe(0);
    const elsewhere = await makeUser();
    await setCountry(elsewhere.userid, 'Chile');
    expect((await q(elsewhere, dear)).body.pricing.shipping).toBe(5);
  });

  it('charges the same shipping on the order that the quote promised', async () => {
    const admin = await makeUser('admin', false);
    await api.post('/api/admin/shipping-rates', { country: '*', rate: 12.5 }, admin.token);
    const u = await makeUser();
    const p = await makeProduct({ price: 40 });
    const res = await cod(u, p);
    expect(Number((await orderRow(res.body.orderid)).order.totalamount)).toBe(40 + 12.5 + 15);
    expect(Number((await db.query(`SELECT shippingcost FROM shipping WHERE orderid = $1`, [res.body.orderid])).rows[0].shippingcost)).toBe(12.5);
  });

  it('ignores disabled rates, upserts on repeat, and can delete', async () => {
    const admin = await makeUser('admin', false);
    const a = await api.post('/api/admin/shipping-rates', { country: 'Peru', rate: 3 }, admin.token);
    const b = await api.post('/api/admin/shipping-rates', { country: 'PERU', rate: 4 }, admin.token);
    expect(b.body.rate.rateid).toBe(a.body.rate.rateid);
    expect(Number(b.body.rate.rate)).toBe(4);
    await api.patch(`/api/admin/shipping-rates/${a.body.rate.rateid}`, { active: false }, admin.token);
    const u = await makeUser();
    await setCountry(u.userid, 'Peru');
    const p = await makeProduct();
    expect((await api.post('/api/checkout/quote', { userid: u.userid, ...p, method: 'card' })).body.pricing.shipping).toBe(5);
    expect((await api.delete(`/api/admin/shipping-rates/${a.body.rate.rateid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/shipping-rates/${a.body.rate.rateid}`, {}, admin.token)).status).toBe(404);
  });

  it('validates input and is admin-only', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    expect((await api.post('/api/admin/shipping-rates', { country: 'X', rate: -1 }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/shipping-rates', { rate: 1 }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/shipping-rates', { country: 'X', rate: 1 }, customer.token)).status).toBe(403);
    expect((await api.get('/api/admin/shipping-rates', customer.token)).status).toBe(403);
  });
});

describe('invoices', () => {
  it('breaks an order into the same figures that were charged', async () => {
    process.env.TAX_RATE_PERCENT = '10';
    const u = await makeUser();
    const p = await makeProduct({ price: 100 });
    const c = await makeCoupon({ pct: 20 });
    const { body } = await cod(u, p, { couponCode: c.code });
    const inv = await loadInvoice(db, body.orderid);
    expect(inv).toMatchObject({ subtotal: 100, discount: 20, couponCode: c.code, shipping: 5, tax: 8, codFee: 15, total: 108, invoiceNumber: `INV-${String(body.orderid).padStart(8, '0')}` });
    // Parts add up to the total.
    expect(inv!.subtotal - inv!.discount + inv!.shipping + inv!.tax + inv!.codFee).toBeCloseTo(inv!.total, 2);
  });

  it('serves a PDF to the owner and to admins, and 404s for everyone else', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const admin = await makeUser('admin', false);
    const p = await makeProduct();
    const { body } = await cod(owner, p);
    const url = `/api/user/invoice/${body.orderid}`;

    const mine = await api.get(url, owner.token).buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on('data', c => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(mine.status).toBe(200);
    expect(mine.headers['content-type']).toBe('application/pdf');
    expect(mine.headers['content-disposition']).toContain(`INV-${String(body.orderid).padStart(8, '0')}.pdf`);
    expect(mine.headers['cache-control']).toContain('no-store');
    expect((mine.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((mine.body as Buffer).length).toBeGreaterThan(1000);

    expect((await api.get(url, admin.token)).status).toBe(200);
    expect((await api.get(url, other.token)).status).toBe(404);
    expect((await api.get(url)).status).toBe(401);
    expect((await api.get('/api/user/invoice/999999', owner.token)).status).toBe(404);
    expect((await api.get('/api/user/invoice/abc', owner.token)).status).toBe(400);
  });
});

describe('admin product creation', () => {
  const full = (over: object = {}) => ({
    title: 'TEST Brand New Thing', description: 'A thing', categoryID: 0, price: 120, discount: 99.5, stock: 25, tags: 'new,thing',
    images: [{ link: 'https://cdn.example.com/a.png', alt: 'front' }, { link: 'https://cdn.example.com/b.png', alt: 'back' }],
    colors: [{ name: 'Red', class: 'bg-red-500' }, { name: 'Blue', class: 'bg-blue-500' }],
    sizes: [{ name: 'S' }, { name: 'M', inStock: false }], ...over,
  });
  const anyCategory = async () => (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid as number;

  it('creates a complete, sellable product in one go', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const res = await api.post('/api/admin/products', full({ categoryID: await anyCategory() }), admin.token);
    expect(res.status).toBe(201);
    const id = res.body.productid;
    const p = (await db.query(`SELECT title, stock, discount, imgid FROM products WHERE productid = $1`, [id])).rows[0];
    expect(p).toMatchObject({ title: 'TEST Brand New Thing', stock: 25 });
    expect(Number(p.discount)).toBe(99.5);
    const imgs = (await db.query(`SELECT isprimary FROM productimages WHERE productid = $1 ORDER BY imageid`, [id])).rows;
    expect(imgs.map(i => i.isprimary)).toEqual([true, false]);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM productcolors WHERE productid = $1`, [id])).rows[0].n).toBe(2);
    expect((await db.query(`SELECT instock FROM productsizes WHERE productid = $1 ORDER BY sizeid`, [id])).rows.map(r => r.instock)).toEqual([true, false]);
    // ...and a customer can actually buy it.
    const color = (await db.query(`SELECT colorid FROM productcolors WHERE productid = $1 LIMIT 1`, [id])).rows[0].colorid;
    const size = (await db.query(`SELECT sizeid FROM productsizes WHERE productid = $1 AND instock LIMIT 1`, [id])).rows[0].sizeid;
    expect((await cod(customer, { productid: id, colorid: color, sizeid: size })).status).toBe(200);
  });

  it('sells items above $999.99 (the old column capped prices there)', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    const res = await api.post('/api/admin/products', full({ categoryID: await anyCategory(), price: 5000, discount: 4999.99, sizes: [{ name: 'M' }], colors: [{ name: 'Red', class: 'x' }] }), admin.token);
    expect(res.status).toBe(201);
    const id = res.body.productid;
    const color = (await db.query(`SELECT colorid FROM productcolors WHERE productid = $1`, [id])).rows[0].colorid;
    const size = (await db.query(`SELECT sizeid FROM productsizes WHERE productid = $1`, [id])).rows[0].sizeid;
    const order = await cod(customer, { productid: id, colorid: color, sizeid: size });
    expect(Number((await orderRow(order.body.orderid)).order.totalamount)).toBe(4999.99 + 5 + 15);
  });

  it('rejects bad input and leaves nothing half-created', async () => {
    const admin = await makeUser('admin', false);
    const cat = await anyCategory();
    const before = (await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n;
    for (const bad of [
      full({ categoryID: cat, title: '' }), full({ categoryID: cat, images: [] }), full({ categoryID: cat, images: [{ link: 'javascript:alert(1)', alt: 'x' }] }),
      full({ categoryID: cat, price: -1 }), full({ categoryID: cat, stock: -5 }), full({ categoryID: cat, colors: [{ name: '', class: 'x' }] }),
    ]) {
      expect((await api.post('/api/admin/products', bad, admin.token)).status).toBe(400);
    }
    expect((await api.post('/api/admin/products', full({ categoryID: 2_000_000_000 }), admin.token)).status).toBe(404);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n).toBe(before);
  });

  it('is admin-only and lists categories for the form', async () => {
    const admin = await makeUser('admin', false);
    const customer = await makeUser();
    expect((await api.post('/api/admin/products', full({ categoryID: await anyCategory() }), customer.token)).status).toBe(403);
    const cats = await api.get('/api/admin/categories', admin.token);
    expect(cats.status).toBe(200);
    expect(cats.body.categories.length).toBeGreaterThan(3);
    expect(cats.body.categories[0]).toHaveProperty('maincategory');
  });
});

describe('abandoned cart reminders', () => {
  // A BEFORE UPDATE trigger stamps updatedat on every change (which is what re-arms reminders),
  // so backdating has to step around it.
  const backdate = async (userid: number, hours: number) => {
    await db.query(`ALTER TABLE cartitems DISABLE TRIGGER update_cartitem_updatedat_trigger`);
    try {
      await db.query(`UPDATE cartitems SET updatedat = now() - ($2 || ' hours')::interval WHERE userid = $1`, [userid, String(hours)]);
    } finally {
      await db.query(`ALTER TABLE cartitems ENABLE TRIGGER update_cartitem_updatedat_trigger`);
    }
  };
  const optIn = (userid: number) => db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [userid]);
  const mailbox = () => { const sent: any[] = []; setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any); return sent; };

  // The recovery cadence is a short sequence (1h / 24h / 72h by default), not a single
  // email: one nudge was leaving recoverable carts on the table.
  it('emails an opted-in customer whose cart went quiet, then steps through the sequence', async () => {
    const sent = mailbox();
    const u = await makeUser();
    await optIn(u.userid);
    const p = await makeProduct({ price: 30 });
    await addToCart(u.userid, p, 2);

    // Too fresh even for the first step.
    expect(await sendCartReminders()).toBe(0);

    // Past the first threshold (1 hour).
    await backdate(u.userid, 2);
    expect(await sendCartReminders()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(u.email);
    expect(sent[0].html).toContain('TEST Product');
    expect(sent[0].html).toContain('$60.00');
    expect(sent[0].html).toContain('opted in');

    // The same step never goes out twice for an unchanged cart.
    expect(await sendCartReminders()).toBe(0);
    expect(sent).toHaveLength(1);

    // Past the second threshold (24 hours) the next step goes out.
    await backdate(u.userid, 25);
    expect(await sendCartReminders()).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it('re-arms when the cart changes, but not before it has gone quiet again', async () => {
    const sent = mailbox();
    const u = await makeUser();
    await optIn(u.userid);
    const p = await makeProduct();
    await addToCart(u.userid, p);
    await backdate(u.userid, 30);
    await sendCartReminders();
    // Real timeline: the reminder went out a couple of days ago, then the customer edited the cart.
    await db.query(`UPDATE cart_reminders SET sent_at = now() - interval '48 hours' WHERE userid = $1`, [u.userid]);
    await db.query(`UPDATE cartitems SET quantity = 3 WHERE userid = $1`, [u.userid]);
    expect(await sendCartReminders()).toBe(0); // edited just now: not idle yet
    await backdate(u.userid, 26);
    expect(await sendCartReminders()).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it('never emails customers who did not opt in', async () => {
    const sent = mailbox();
    const u = await makeUser(); // promotional is null
    const optedOut = await makeUser();
    await db.query(`UPDATE users SET promotional = false WHERE userid = $1`, [optedOut.userid]);
    const p = await makeProduct();
    for (const x of [u, optedOut]) { await addToCart(x.userid, p); await backdate(x.userid, 48); }
    expect(await sendCartReminders()).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('stops after the last step, and skips carts that are too old or all sold out', async () => {
    const sent = mailbox();
    const u = await makeUser();
    await optIn(u.userid);
    const p = await makeProduct();
    await addToCart(u.userid, p);

    // Each step goes out once for one cart state; the sequence is finite. The cart keeps
    // one timestamp throughout: moving it again would be a cart edit, which legitimately
    // restarts the sequence.
    const ageTo = async (hours: number) => {
      await db.query(`ALTER TABLE cartitems DISABLE TRIGGER update_cartitem_updatedat_trigger`);
      try {
        await db.query(`UPDATE cartitems SET updatedat = LOCALTIMESTAMP - make_interval(hours => $2) WHERE userid = $1`, [u.userid, hours]);
        // Keep the recorded steps on the same cart state so they are recognised.
        await db.query(`UPDATE cart_reminder_steps SET cart_updated_at = LOCALTIMESTAMP - make_interval(hours => $2) WHERE userid = $1`, [u.userid, hours]);
      } finally {
        await db.query(`ALTER TABLE cartitems ENABLE TRIGGER update_cartitem_updatedat_trigger`);
      }
    };
    await ageTo(2);
    expect(await sendCartReminders()).toBe(1);   // step 1
    expect(await sendCartReminders()).toBe(0);   // step 1 only once
    await ageTo(25);
    expect(await sendCartReminders()).toBe(1);   // step 2
    await ageTo(73);
    expect(await sendCartReminders()).toBe(1);   // step 3
    const afterSequence = sent.length;
    expect(afterSequence).toBe(3);

    // A cart older than the window is left alone.
    const stale = await makeUser();
    await optIn(stale.userid);
    await addToCart(stale.userid, p);
    await backdate(stale.userid, 24 * 30);
    expect(await sendCartReminders()).toBe(0);

    // So is one whose items cannot be bought.
    const soldOut = await makeUser();
    await optIn(soldOut.userid);
    const gone = await makeProduct({ stock: 0 });
    await addToCart(soldOut.userid, gone);
    await backdate(soldOut.userid, 30);
    expect(await sendCartReminders()).toBe(0);
  });

  it('does not use up the reminder when mail cannot be sent', async () => {
    setTransport(null);
    const u = await makeUser();
    await optIn(u.userid);
    await addToCart(u.userid, await makeProduct());
    await backdate(u.userid, 30);
    expect(await sendCartReminders()).toBe(0);
    expect((await emailsSent()).at(-1)).toMatchObject({ template: 'cart_reminder', status: 'skipped' });
    const sent = mailbox();
    expect(await sendCartReminders()).toBe(1); // mail is back: it still goes out
    expect(sent).toHaveLength(1);
  });

  it('escapes product names in the email', async () => {
    const sent = mailbox();
    const u = await makeUser();
    await optIn(u.userid);
    const p = await makeProduct();
    await db.query(`UPDATE products SET title = $2 WHERE productid = $1`, [p.productid, 'TEST <script>alert(1)</script>']);
    await addToCart(u.userid, p);
    await backdate(u.userid, 30);
    await sendCartReminders();
    expect(sent[0].html).not.toContain('<script>');
  });
});

describe('housekeeping and sitemap data', () => {
  it('prunes stale payment snapshots and old webhook ids, keeping recent ones', async () => {
    const u = await makeUser();
    await db.query(`INSERT INTO checkout_sessions (intent_id, userid, items, pricing, source, createdat) VALUES
      ('pi_old', $1, '[]', '{}', 'cart', now() - interval '20 days'), ('pi_new', $1, '[]', '{}', 'cart', now())`, [u.userid]);
    await db.query(`INSERT INTO stripe_events (event_id, type, processed_at) VALUES ('evt_old','x', now() - interval '40 days'), ('evt_new','x', now())`);
    await prune();
    expect((await db.query(`SELECT intent_id FROM checkout_sessions`)).rows).toEqual([{ intent_id: 'pi_new' }]);
    expect((await db.query(`SELECT event_id FROM stripe_events`)).rows).toEqual([{ event_id: 'evt_new' }]);
  });

  it('serves a product page for products with no seller (admin-created ones have none)', async () => {
    const p = await makeProduct();
    expect((await db.query(`SELECT seller_id FROM products WHERE productid = $1`, [p.productid])).rows[0].seller_id).toBeNull();
    const res = await api.get(`/api/product/${p.productid}`);
    expect(res.status).toBe(200);
    expect(res.body.data.productid).toBe(p.productid);
  });

  it('serves page-metadata facts without counting a view, and 404s cleanly', async () => {
    const p = await makeProduct({ price: 25, stock: 4 });
    const views = async () => (await db.query(`SELECT views FROM productparams WHERE productid = $1`, [p.productid])).rows[0].views;
    const before = await views();
    const res = await api.get(`/api/seo/product/${p.productid}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ productid: p.productid, stock: 4, image: '/x.png' });
    expect(Number(res.body.price)).toBe(25);
    expect(await views()).toBe(before);
    expect((await api.get('/api/seo/product/99999999')).status).toBe(404);
    expect((await api.get('/api/seo/product/abc')).status).toBe(404);
  });

  it('serves sitemap data without any user information', async () => {
    const p = await makeProduct();
    const res = await api.get('/api/seo/sitemap');
    expect(res.status).toBe(200);
    expect(res.body.products.map((x: any) => x.productid)).toContain(p.productid);
    expect(res.body.categories.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toMatch(/email|password|@/);
  });
});
