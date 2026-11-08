import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { signUnsubscribeToken, signTrackToken } from '../lib/auth';
import { sendCartReminders } from '../lib/housekeeping';
import { csvCell } from '../routes/adminExtra';
import { drainEmails, setTransport } from '../lib/mailer';
import { addToCart, api, app, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);
const mailbox = () => { const sent: any[] = []; setTransport({ sendMail: async (m: any) => { sent.push(m); } } as any); return sent; };
const addr = (u: { userid: number }, over: Record<string, any> = {}) => ({
  userID: u.userid, addressType: 'Home', userName: 'Audit Person', contactNumber: '9876543210', addressLine1: '1 Main Street', addressLine2: 'Apt 2',
  city: 'Townsville', state: 'CA', country: 'United States', postalCode: '94043', ...over,
});
const insertAddr = (u: { userid: number; token: string }, over?: Record<string, any>) => api.post('/api/update/user/insert/address', addr(u, over), u.token);

describe('addresses accept real-world input (and say why when they refuse)', () => {
  it.each([
    ['US ZIP', { postalCode: '94043' }], ['US ZIP+4', { postalCode: '94043-1234' }], ['UK postcode', { postalCode: 'SW1A 1AA' }],
    ['leading-zero ZIP', { postalCode: '02134' }], ['Indian PIN', { postalCode: '110001' }], ['blank line 2', { addressLine2: '' }],
    ['no line 2 at all', { addressLine2: undefined }], ['international phone', { contactNumber: '+1 415 555 0123' }],
    ['long state', { state: 'Northern Territory' }], ['two-letter name', { userName: 'Li' }], ['apostrophe in name', { userName: "Siobhan O'Brien" }],
  ])('accepts %s', async (_label, over) => {
    const u = await makeUser('customer', false);
    expect((await insertAddr(u, over)).status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM addresses WHERE userid = $1`, [u.userid])).rows[0].n).toBe(1);
  });

  it('accepts the form\'s upper-case HOME/WORK and stores capitals, whatever case arrives', async () => {
    const u = await makeUser('customer', false);
    for (const t of ['HOME', 'work', 'Home']) expect((await insertAddr(u, { addressType: t })).status).toBe(200);
    expect((await db.query(`SELECT DISTINCT addresstype FROM addresses WHERE userid = $1 ORDER BY 1`, [u.userid])).rows.map(r => r.addresstype)).toEqual(['HOME', 'WORK']);
  });

  it('stores what was typed, not an HTML-escaped copy', async () => {
    const u = await makeUser('customer', false);
    await insertAddr(u, { userName: "Siobhan O'Brien", addressLine1: '5 Tom & Jerry Way' });
    const row = (await db.query(`SELECT username, addressline1 FROM addresses WHERE userid = $1`, [u.userid])).rows[0];
    expect(row).toEqual({ username: "Siobhan O'Brien", addressline1: '5 Tom & Jerry Way' });
  });

  it.each([
    ['postal code of symbols', { postalCode: '!!!!!' }, 'postalCode'], ['too-short postal code', { postalCode: '1' }, 'postalCode'],
    ['phone with letters', { contactNumber: 'call me' }, 'contactNumber'], ['empty city', { city: '' }, 'city'],
    ['bad address type', { addressType: 'Boat' }, 'addressType'], ['empty street', { addressLine1: '' }, 'addressLine1'],
  ])('refuses %s with a 400 that names the field', async (_l, over, field) => {
    const u = await makeUser('customer', false);
    const res = await insertAddr(u, over);
    expect(res.status).toBe(400);
    expect(res.body.fields).toContain(field);
    expect(res.body.error).toBeTruthy();
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM addresses WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });

  it('applies the same rules when editing an address and in the account-page route', async () => {
    const u = await makeUser('customer', false);
    await insertAddr(u);
    const id = (await db.query(`SELECT addressid FROM addresses WHERE userid = $1`, [u.userid])).rows[0].addressid;
    const edit = await request(app).put('/api/update/user/update/address').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token)
      .send({ ...addr(u, { postalCode: 'SW1A 1AA', state: 'Greater London' }), addressID: id });
    expect(edit.status).toBe(200);
    expect((await db.query(`SELECT postalcode, state FROM addresses WHERE addressid = $1`, [id])).rows[0]).toEqual({ postalcode: 'SW1A 1AA', state: 'Greater London' });
    const second = await api.post('/api/user/insert/address', addr(u, { postalCode: '02134' }), u.token);
    expect(second.status).toBe(200);
  });

  it('lets a US customer check out end to end', async () => {
    const u = await makeUser('customer', false);
    await insertAddr(u);
    const p = await makeProduct();
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, ...p })).status).toBe(200);
  });

  it('guest checkout takes the same addresses', async () => {
    const res = await api.post('/api/guest/start', {
      email: `g${Date.now()}@example.com`, name: 'Li', phone: '+44 20 7946 0958',
      address: { line1: '10 Downing Street', city: 'London', state: 'Greater London', country: 'United Kingdom', postalcode: 'SW1A 2AA' },
    });
    expect(res.status).toBe(200);
  });

  it('sign-up takes international phone numbers and short names', async () => {
    const res = await api.post('/api/user/signup/false', { userName: 'Li', email: `li${Date.now()}@test.local`, password: 'Passw0rd!Pass', mobile_number: '+44 7911 123456', dob: '1990-01-01' });
    expect(res.status).toBe(200);
  });
});

describe('wishlist to cart', () => {
  const wish = async (u: { userid: number }, p: { productid: number }) =>
    (await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2) RETURNING wishlistitemid`, [u.userid, p.productid])).rows[0].wishlistitemid as number;
  const move = (u: { token: string }, id: number) => api.post('/api/user/wishlist/move-to-cart', { wishlistItemID: id }, u.token);

  it('moves an item with a single option into the cart and off the wishlist', async () => {
    const u = await makeUser(); const p = await makeProduct();
    const id = await wish(u, p);
    const res = await move(u, id);
    expect(res.status).toBe(200);
    expect((await db.query(`SELECT productid, colorid, sizeid, quantity FROM cartitems WHERE userid = $1`, [u.userid])).rows).toEqual([{ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1 }]);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM wishlistitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });

  it('moves an option-less product too', async () => {
    const u = await makeUser(); const p = await makeProduct({ variants: false });
    expect((await move(u, await wish(u, p))).status).toBe(200);
    expect((await db.query(`SELECT colorid, sizeid FROM cartitems WHERE userid = $1`, [u.userid])).rows[0]).toEqual({ colorid: null, sizeid: null });
  });

  it('asks the customer to choose when there is a real choice, and keeps the wishlist item', async () => {
    const u = await makeUser(); const p = await makeProduct();
    await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'L',true)`, [p.productid]);
    const id = await wish(u, p);
    const res = await move(u, id);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'NEEDS_OPTIONS', productid: p.productid });
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM wishlistitems WHERE wishlistitemid = $1`, [id])).rows[0].n).toBe(1);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });

  it('refuses out-of-stock and archived products, other people\'s items, and anonymous callers', async () => {
    const u = await makeUser(); const other = await makeUser();
    const oos = await makeProduct({ stock: 0 }); const gone = await makeProduct();
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [gone.productid]);
    expect((await move(u, await wish(u, oos))).body.code).toBe('OUT_OF_STOCK');
    expect((await move(u, await wish(u, gone))).status).toBe(404);
    const mine = await wish(u, await makeProduct());
    expect((await move(other, mine)).status).toBe(404);
    expect((await api.post('/api/user/wishlist/move-to-cart', { wishlistItemID: mine })).status).toBe(401);
    expect((await api.post('/api/user/wishlist/move-to-cart', {}, u.token)).status).toBe(400);
  });
});

describe('out-of-stock items stay out of carts', () => {
  it('the add-to-cart route refuses them', async () => {
    const u = await makeUser(); const p = await makeProduct({ stock: 0 });
    const res = await api.post('/api/user/insert/cartitem', { userID: u.userid, productID: p.productid, quantity: 1, sizeID: p.sizeid, colorID: p.colorid });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUT_OF_STOCK');
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });
  it('guest and merged carts skip them', async () => {
    const u = await makeUser(); const oos = await makeProduct({ stock: 0 }); const ok = await makeProduct();
    const merged = await api.post('/api/user/cart/merge', { items: [{ productID: oos.productid, colorID: oos.colorid, sizeID: oos.sizeid, quantity: 1 }, { productID: ok.productid, colorID: ok.colorid, sizeID: ok.sizeid, quantity: 1 }] }, u.token);
    expect(merged.body).toEqual({ added: 1, skipped: 1 });
  });
});

describe('marketing email preferences', () => {
  it('lets a customer switch offers and reminders off and on', async () => {
    const u = await makeUser();
    expect((await api.post('/api/user/preferences', { promotional: true }, u.token)).body).toEqual({ promotional: true });
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [u.userid])).rows[0].promotional).toBe(true);
    await api.post('/api/user/preferences', { promotional: false }, u.token);
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [u.userid])).rows[0].promotional).toBe(false);
    expect((await api.post('/api/user/preferences', { promotional: true })).status).toBe(401);
    expect((await api.post('/api/user/preferences', {}, u.token)).status).toBe(400);
  });

  it('the reminder email carries a working one-click unsubscribe link, and afterwards no more reminders arrive', async () => {
    const sent = mailbox();
    const u = await makeUser();
    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [u.userid]);
    await addToCart(u.userid, await makeProduct());
    await db.query(`ALTER TABLE cartitems DISABLE TRIGGER update_cartitem_updatedat_trigger`);
    await db.query(`UPDATE cartitems SET updatedat = now() - interval '30 hours' WHERE userid = $1`, [u.userid]);
    await db.query(`ALTER TABLE cartitems ENABLE TRIGGER update_cartitem_updatedat_trigger`);
    expect(await sendCartReminders()).toBe(1);
    const token = decodeURIComponent(/unsubscribe\?token=([^"&\s<]+)/.exec(sent[0].html)![1]);
    expect((await api.post('/api/user/unsubscribe', { token })).status).toBe(200);
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [u.userid])).rows[0].promotional).toBe(false);
    await db.query(`DELETE FROM cart_reminders WHERE userid = $1`, [u.userid]);
    expect(await sendCartReminders()).toBe(0);
  });

  it('rejects forged, tampered and wrong-purpose unsubscribe tokens', async () => {
    const u = await makeUser();
    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [u.userid]);
    const jwt = (await import('jsonwebtoken')).default;
    for (const t of [signUnsubscribeToken(u.userid).slice(0, -4) + 'abcd', jwt.sign({ uid: u.userid, purpose: 'unsubscribe' }, 'attacker-key'), jwt.sign({ uid: u.userid, purpose: 'track' }, process.env.JWT_ENCRYPTION_KEY as string), jwt.sign({ uid: u.userid }, process.env.JWT_ENCRYPTION_KEY as string), signTrackToken(u.userid), u.token, 'x'.repeat(40)]) {
      expect((await api.post('/api/user/unsubscribe', { token: t })).status).toBe(400);
    }
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [u.userid])).rows[0].promotional).toBe(true);
  });
});

describe('contact form and admin inbox', () => {
  const msg = (over: Record<string, any> = {}) => ({ name: 'Kim Customer', email: `kim${Date.now()}@example.com`, phone: '+1 415 555 0123', method: 'email', message: 'Where is my order, please?', ...over });

  it('always keeps the message, even when the mail server is down, and says so truthfully', async () => {
    setTransport({ sendMail: async () => { throw new Error('smtp down'); } } as any);
    process.env.SMTP_SUPPORT = 'support@shop.test';
    try {
      const res = await api.post('/api/contact', msg());
      expect(res.status).toBe(200);
      const row = (await db.query(`SELECT message, mail_status FROM contact_queries WHERE queryid = $1`, [res.body.id])).rows[0];
      expect(row).toEqual({ message: 'Where is my order, please?', mail_status: 'failed' });
    } finally { delete process.env.SMTP_SUPPORT; }
  });

  it('forwards to support with the customer as reply-to, and escapes what they typed', async () => {
    const sent = mailbox();
    process.env.SMTP_SUPPORT = 'support@shop.test';
    try {
      const res = await api.post('/api/contact', msg({ name: 'Eve <script>', message: '<img src=x onerror=alert(1)>' }));
      expect(res.status).toBe(200);
      await drainEmails();
      expect(sent[0].to).toBe('support@shop.test');
      expect(sent[0].replyTo).toMatch(/@example\.com$/);
      expect(sent[0].html).not.toContain('<script>');
      expect(sent[0].html).not.toContain('<img src=x');
    } finally { delete process.env.SMTP_SUPPORT; }
  });

  it('returns field-level errors for bad input', async () => {
    const res = await api.post('/api/contact', msg({ phone: 'abc', message: '' }));
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual(expect.arrayContaining(['phone']));
  });

  it('shows messages to admins, who can mark them handled; customers cannot read them', async () => {
    const admin = await makeUser('admin', false); const customer = await makeUser();
    await api.post('/api/contact', msg());
    const first = await api.get('/api/admin/messages?status=open', admin.token);
    expect(first.body.messages.length).toBeGreaterThan(0);
    const id = first.body.messages[0].queryid;
    expect((await api.patch(`/api/admin/messages/${id}`, { handled: true }, admin.token)).status).toBe(200);
    expect((await api.get('/api/admin/messages?status=handled', admin.token)).body.messages.map((m: any) => m.queryid)).toContain(id);
    expect((await api.get('/api/admin/messages?status=open', admin.token)).body.messages.map((m: any) => m.queryid)).not.toContain(id);
    expect((await api.get('/api/admin/messages', customer.token)).status).toBe(403);
    expect((await api.patch('/api/admin/messages/999999', { handled: true }, admin.token)).status).toBe(404);
  });
});

describe('transactional email identity', () => {
  it('the password code email names the store, has the code, and carries no leftover template text', async () => {
    const sent = mailbox();
    process.env.STORE_NAME = 'Acme Goods';
    try {
      const u = await makeUser();
      expect((await api.post('/api/user/send-forgot-otp', { email: u.email })).status).toBe(200);
      await drainEmails();
      expect(sent).toHaveLength(1);
      const code = (await db.query(`SELECT otp FROM users WHERE userid = $1`, [u.userid])).rows[0].otp.split(':')[0];
      expect(sent[0].html).toContain(code);
      expect(sent[0].html).toContain('Acme Goods');
      expect(sent[0].html).not.toMatch(/Github|Notes-Todo|programmer\.net|Open-Source/i);
    } finally { delete process.env.STORE_NAME; }
  });
  it('an unknown address still gets the same answer and no email', async () => {
    const sent = mailbox();
    expect((await api.post('/api/user/send-forgot-otp', { email: 'nobody@example.com' })).status).toBe(200);
    expect(sent).toHaveLength(0);
  });
});

describe('blog articles by id', () => {
  it('returns one article, and 404s for unknown or malformed ids', async () => {
    const id = (await db.query(`SELECT article_id FROM articles LIMIT 1`)).rows[0]?.article_id;
    if (id) {
      const res = await api.get(`/api/articles/${id}`);
      expect(res.status).toBe(200);
      expect(res.body.data.article_id).toBe(id);
    }
    expect((await api.get('/api/articles/99999999')).status).toBe(404);
    expect((await api.get('/api/articles/abc')).status).toBe(404);
  });
});

describe('admin product editing', () => {
  const full = async (p: { productid: number }, admin: { token: string }) => (await api.get(`/api/admin/products/${p.productid}`, admin.token)).body;

  it('reads everything about a product, and edits description, tags, category and flags', async () => {
    const admin = await makeUser('admin', false); const p = await makeProduct();
    const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
    const before = await full(p, admin);
    expect(before.images).toHaveLength(1); expect(before.colors).toHaveLength(1); expect(before.sizes).toHaveLength(1);
    expect((await api.patch(`/api/admin/products/${p.productid}/details`, { description: 'New text', tags: 'a,b', categoryID: cat, isNew: false, isSale: true }, admin.token)).status).toBe(200);
    const after = await full(p, admin);
    expect(after.product).toMatchObject({ description: 'New text', tags: 'a,b', categoryid: cat, isnew: false, issale: true });
    expect((await api.patch(`/api/admin/products/${p.productid}/details`, { categoryID: 2_000_000_000 }, admin.token)).status).toBe(404);
    expect((await api.get('/api/admin/products/99999999', admin.token)).status).toBe(404);
  });

  it('manages images: add, change the primary, and never remove the last one', async () => {
    const admin = await makeUser('admin', false); const p = await makeProduct();
    const added = await api.post(`/api/admin/products/${p.productid}/images`, { link: 'https://cdn.example.com/2.png', alt: 'second' }, admin.token);
    expect(added.status).toBe(201);
    const second = added.body.imageid;
    let d = await full(p, admin);
    expect(d.images.map((i: any) => i.isprimary)).toEqual([true, false]);
    expect((await api.post(`/api/admin/images/${second}/primary`, {}, admin.token)).status).toBe(200);
    d = await full(p, admin);
    expect(d.images[0].imageid).toBe(second);
    expect((await db.query(`SELECT imgid FROM products WHERE productid = $1`, [p.productid])).rows[0].imgid).toBe(String(second));
    // removing the primary promotes the other one
    expect((await api.delete(`/api/admin/images/${second}`, {}, admin.token)).status).toBe(200);
    d = await full(p, admin);
    expect(d.images).toHaveLength(1); expect(d.images[0].isprimary).toBe(true);
    const last = await api.delete(`/api/admin/images/${d.images[0].imageid}`, {}, admin.token);
    expect(last.status).toBe(409);
    expect(last.body.error).toMatch(/at least one image/i);
    expect((await api.post(`/api/admin/products/${p.productid}/images`, { link: 'javascript:alert(1)', alt: 'x' }, admin.token)).status).toBe(400);
  });

  it('manages colours and sizes, and protects ones customers are using', async () => {
    const admin = await makeUser('admin', false); const buyer = await makeUser(); const p = await makeProduct();
    const c = await api.post(`/api/admin/products/${p.productid}/colors`, { name: 'Green', class: 'bg-green-500' }, admin.token);
    const s = await api.post(`/api/admin/products/${p.productid}/sizes`, { name: 'XL', inStock: false }, admin.token);
    expect([c.status, s.status]).toEqual([201, 201]);
    expect((await api.patch(`/api/admin/colors/${c.body.colorid}`, { name: 'Forest' }, admin.token)).status).toBe(200);
    expect((await api.patch(`/api/admin/sizes/${s.body.sizeid}`, { inStock: true }, admin.token)).status).toBe(200);
    const d = await full(p, admin);
    expect(d.colors.find((x: any) => x.colorid === c.body.colorid).colorname).toBe('Forest');
    expect(d.sizes.find((x: any) => x.sizeid === s.body.sizeid).instock).toBe(true);
    // unused: deletable
    expect((await api.delete(`/api/admin/colors/${c.body.colorid}`, {}, admin.token)).status).toBe(200);
    expect((await api.delete(`/api/admin/sizes/${s.body.sizeid}`, {}, admin.token)).status).toBe(200);
    // the original ones are in a past order: protected
    await api.post('/api/payment-on-delivery/create-order', { userid: buyer.userid, ...p });
    expect((await api.delete(`/api/admin/colors/${p.colorid}`, {}, admin.token)).status).toBe(409);
    const sz = await api.delete(`/api/admin/sizes/${p.sizeid}`, {}, admin.token);
    expect(sz.status).toBe(409);
    expect(sz.body.error).toMatch(/past orders/i);
    expect((await api.delete('/api/admin/colors/99999999', {}, admin.token)).status).toBe(404);
  });

  it('is admin-only', async () => {
    const customer = await makeUser(); const p = await makeProduct();
    for (const [m, url] of [['get', `/api/admin/products/${p.productid}`], ['patch', `/api/admin/products/${p.productid}/details`], ['post', `/api/admin/products/${p.productid}/images`], ['delete', '/api/admin/colors/1'], ['get', '/api/admin/customers'], ['get', '/api/admin/messages'], ['get', '/api/admin/export/orders.csv']] as const) {
      const res = m === 'get' ? await api.get(url, customer.token) : await (api as any)[m](url, {}, customer.token);
      expect(res.status, `${m} ${url}`).toBe(403);
    }
  });
});

describe('admin customers and exports', () => {
  it('lists real customers with order counts and spend; leaves out guests and deleted accounts', async () => {
    const admin = await makeUser('admin', false); const c = await makeUser();
    const p = await makeProduct({ price: 30 });
    await api.post('/api/payment-on-delivery/create-order', { userid: c.userid, ...p });
    const g = await api.post('/api/guest/start', { email: 'guest@example.com', name: 'Guest Gary', phone: '9876543210', address: { line1: '1 St', city: 'Town', state: 'TS', country: 'US', postalcode: '12345' } });
    const res = await api.get(`/api/admin/customers?q=${encodeURIComponent(c.email)}`, admin.token);
    expect(res.body.customers).toHaveLength(1);
    expect(res.body.customers[0]).toMatchObject({ email: c.email, orders: 1, verified: true });
    expect(Number(res.body.customers[0].spent)).toBe(50);
    const all = (await api.get('/api/admin/customers', admin.token)).body.customers.map((x: any) => x.userid);
    expect(all).not.toContain(g.body.userID);
    await db.query(`DELETE FROM users WHERE userid = $1`, [g.body.userID]);
  });

  it('exports CSVs with a header, one row per record, and nothing that spreadsheets would execute', async () => {
    const admin = await makeUser('admin', false); const c = await makeUser();
    await db.query(`UPDATE users SET username = '=HYPERLINK("http://evil","click")' WHERE userid = $1`, [c.userid]);
    const p = await makeProduct({ price: 12 });
    await api.post('/api/payment-on-delivery/create-order', { userid: c.userid, ...p });
    const orders = await api.get('/api/admin/export/orders.csv', admin.token);
    expect(orders.status).toBe(200);
    expect(orders.headers['content-type']).toContain('text/csv');
    expect(orders.headers['content-disposition']).toMatch(/orders-\d{4}-\d{2}-\d{2}\.csv/);
    expect(orders.headers['cache-control']).toContain('no-store');
    expect(orders.text.split('\r\n')[0]).toContain('order_id,placed_at,status');
    expect(orders.text).toContain(`'=HYPERLINK(""http://evil"",""click"")`);
    expect(orders.text).not.toMatch(/(^|,)=HYPERLINK/m);
    expect((await api.get('/api/admin/export/customers.csv', admin.token)).text).toContain('marketing_opt_in');
    expect((await api.get('/api/admin/export/products.csv', admin.token)).text).toContain(String(p.productid));
  });

  it('csvCell quotes and neutralises correctly', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+44 123')).toBe("'+44 123");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@sum')).toBe("'@sum");
    expect(csvCell(null)).toBe('');
    expect(csvCell(new Date('2026-01-02T03:04:05Z'))).toBe('2026-01-02T03:04:05.000Z');
  });
});
