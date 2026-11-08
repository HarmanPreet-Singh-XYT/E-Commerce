import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(async () => { await resetData(); await db.query(`DELETE FROM users WHERE is_guest`); });

let n = 0;
const form = (items?: any[], over: Record<string, any> = {}) => ({
  email: `cart${Date.now()}x${++n}@example.com`, name: 'Gina Guest', phone: '9876543210',
  address: { line1: '1 Guest Road', city: 'Townsville', state: 'TS', country: 'India', postalcode: '123456' }, ...(items ? { items } : {}), ...over,
});
const line = (p: { productid: number; colorid: number; sizeid: number }, quantity = 1) => ({ productID: p.productid, colorID: p.colorid, sizeID: p.sizeid, quantity });
const cartOf = async (userid: number) => (await db.query(`SELECT productid, colorid, sizeid, quantity FROM cartitems WHERE userid = $1 ORDER BY cartitemid`, [userid])).rows;

describe('guest cart', () => {
  it('turns a browser-held cart into a real cart for the guest and checks out as ONE order', async () => {
    const a = await makeProduct({ price: 30 });
    const b = await makeProduct({ price: 20 });
    const g = await api.post('/api/guest/start', form([line(a, 2), line(b, 1)]));
    expect(g.status).toBe(200);
    expect(g.body.cart).toEqual({ added: 2, skipped: 0 });
    expect(await cartOf(g.body.userID)).toHaveLength(2);

    const order = await api.post('/api/cart-payment-on-delivery/create-order', { userID: g.body.userID }, g.body.token);
    expect(order.status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(1);
    const row = (await db.query(`SELECT totalamount, contact_email FROM orders WHERE orderid = $1`, [order.body.orderid])).rows[0];
    expect(Number(row.totalamount)).toBe(80 + 5 + 15); // (30*2 + 20) + shipping + COD
    expect(row.contact_email).toMatch(/@example\.com$/);
    expect(await cartOf(g.body.userID)).toEqual([]); // emptied by the order
  });

  it('keeps colour/size variants of the same product as separate lines, and merges true duplicates', async () => {
    const p = await makeProduct();
    const size2 = (await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'L',true) RETURNING sizeid`, [p.productid])).rows[0].sizeid;
    const g = await api.post('/api/guest/start', form([line(p, 1), { ...line(p, 2), sizeID: size2 }, line(p, 3)]));
    expect(g.body.cart.added).toBe(3);
    const rows = await cartOf(g.body.userID);
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.sizeid === p.sizeid)!.quantity).toBe(4);
    expect(rows.find(r => r.sizeid === size2)!.quantity).toBe(2);
  });

  it('skips invalid lines instead of failing the whole cart, and reports how many', async () => {
    const good = await makeProduct();
    const other = await makeProduct();
    const archived = await makeProduct();
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [archived.productid]);
    const g = await api.post('/api/guest/start', form([
      line(good, 1),
      { ...line(good, 1), sizeID: other.sizeid },       // size belongs to a different product
      { ...line(good, 1), colorID: 0 },                 // product has colours: a choice is required
      { productID: 999999999, colorID: 0, sizeID: 0, quantity: 1 }, // no such product
      line(archived, 1),
    ]));
    expect(g.status).toBe(200);
    expect(g.body.cart).toEqual({ added: 1, skipped: 4 });
    expect(await cartOf(g.body.userID)).toEqual([{ productid: good.productid, colorid: good.colorid, sizeid: good.sizeid, quantity: 1 }]);
  });

  it('rejects malformed carts outright', async () => {
    const p = await makeProduct();
    for (const items of [[{ ...line(p), quantity: 0 }], [{ ...line(p), quantity: 100 }], [{ ...line(p), productID: 'x' }], [{ ...line(p), colorID: -1 }], 'nope', Array.from({ length: 51 }, () => line(p))]) {
      expect((await api.post('/api/guest/start', form(items as any))).status, JSON.stringify(items).slice(0, 40)).toBe(400);
    }
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE is_guest`)).rows[0].n).toBe(0);
  });

  it('works with no cart at all (single-product guest checkout is unchanged)', async () => {
    const g = await api.post('/api/guest/start', form());
    expect(g.status).toBe(200);
    expect(g.body.cart).toEqual({ added: 0, skipped: 0 });
  });

  it('is all-or-nothing with the guest account: a failure creates neither', async () => {
    const before = (await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE is_guest`)).rows[0].n;
    const p = await makeProduct();
    await db.query(`ALTER TABLE cartitems RENAME TO cartitems_x`);
    try {
      expect((await api.post('/api/guest/start', form([line(p)]))).status).toBe(500);
    } finally { await db.query(`ALTER TABLE cartitems_x RENAME TO cartitems`); }
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM users WHERE is_guest`)).rows[0].n).toBe(before);
  });

  it('prices and stock-checks the guest cart server-side like any other (no oversell, quantity caps)', async () => {
    const p = await makeProduct({ stock: 2, price: 10 });
    const g = await api.post('/api/guest/start', form([line(p, 5)]));
    const res = await api.post('/api/cart-payment-on-delivery/create-order', { userID: g.body.userID }, g.body.token);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUT_OF_STOCK');
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders`)).rows[0].n).toBe(0);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(2);
  });
});

describe('merging a logged-out cart into an account on sign-in', () => {
  const merge = (token: string | undefined, items: any[]) => api.post('/api/user/cart/merge', { items }, token);

  it('adds the lines and sums quantities with what is already in the account cart', async () => {
    const u = await makeUser();
    const a = await makeProduct();
    const b = await makeProduct();
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,2,$3,$4)`, [u.userid, a.productid, a.sizeid, a.colorid]);
    const res = await merge(u.token, [line(a, 3), line(b, 1)]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ added: 2, skipped: 0 });
    const rows = await cartOf(u.userid);
    expect(rows.find(r => r.productid === a.productid)!.quantity).toBe(5);
    expect(rows.find(r => r.productid === b.productid)!.quantity).toBe(1);
  });

  it('caps a line at 99 and ignores lines that are no longer valid', async () => {
    const u = await makeUser();
    const a = await makeProduct();
    await merge(u.token, [line(a, 90)]);
    const res = await merge(u.token, [line(a, 50), { productID: 999999999, colorID: 0, sizeID: 0, quantity: 1 }]);
    expect(res.body).toEqual({ added: 1, skipped: 1 });
    expect((await cartOf(u.userid))[0].quantity).toBe(99);
  });

  it('needs a session, validates input, and only ever touches the caller\'s own cart', async () => {
    const victim = await makeUser();
    const attacker = await makeUser();
    const p = await makeProduct();
    expect((await merge(undefined, [line(p)])).status).toBe(401);
    expect((await merge(attacker.token, [])).status).toBe(400);
    expect((await merge(attacker.token, [{ ...line(p), quantity: 0 }])).status).toBe(400);
    // A userID in the body can't redirect the merge to someone else.
    const res = await api.post('/api/user/cart/merge', { userID: victim.userid, items: [line(p)] }, attacker.token);
    expect(res.status).toBe(403);
    expect(await cartOf(victim.userid)).toEqual([]);
  });
});

describe('products without colour or size options', () => {
  it('can be bought directly, from a guest cart, and via a card payment', async () => {
    const { store, setIntentStatus } = await import('./fakeStripe');
    const p = await makeProduct({ price: 12, variants: false });
    const u = await makeUser();
    const direct = await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: p.productid, colorid: 0, sizeid: 0 });
    expect(direct.status).toBe(200);
    const item = (await db.query(`SELECT colorid, sizeid FROM orderitems WHERE orderid = $1`, [direct.body.orderid])).rows[0];
    expect(item).toEqual({ colorid: null, sizeid: null });

    const g = await api.post('/api/guest/start', form([line(p, 2)]));
    expect(g.body.cart.added).toBe(1);
    expect((await api.post('/api/cart-payment-on-delivery/create-order', { userID: g.body.userID }, g.body.token)).status).toBe(200);

    const v = await makeUser();
    await api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: v.userid, colorID: 0, sizeID: 0 });
    const id = [...store.intents.keys()][0];
    setIntentStatus(id, 'succeeded');
    expect((await api.post('/api/card/create-order', { userid: v.userid, productid: p.productid, colorid: 0, sizeid: 0, paymentid: id })).status).toBe(200);
  });

  it('still rejects an invented option for a product that has none, and a missing option for one that does', async () => {
    const plain = await makeProduct({ variants: false });
    const full = await makeProduct();
    const u = await makeUser();
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: plain.productid, colorid: full.colorid, sizeid: 0 })).status).toBe(404);
    expect((await api.post('/api/payment-on-delivery/create-order', { userid: u.userid, productid: full.productid, colorid: 0, sizeid: 0 })).status).toBe(404);
  });

  it('shows in the cart checkout summary with null options', async () => {
    const p = await makeProduct({ price: 9, variants: false });
    const g = await api.post('/api/guest/start', form([line(p, 1)]));
    const res = await api.get(`/api/checkout-cart/product-details/${g.body.userID}`, g.body.token);
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0]).toMatchObject({ sizename: null, colorname: null, quantity: 1 });
  });
});

describe('cart display', () => {
  it('shows each cart line once with its own colour and size (it used to repeat every colour x size combination)', async () => {
    const p = await makeProduct();
    const red = p.colorid;
    const blue = (await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,'Blue','bg-blue-500') RETURNING colorid`, [p.productid])).rows[0].colorid;
    const large = (await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'L',true) RETURNING sizeid`, [p.productid])).rows[0].sizeid;
    const u = await makeUser();
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,1,$3,$4),($1,$2,2,$5,$6)`, [u.userid, p.productid, p.sizeid, red, large, blue]);
    const res = await api.post('/api/user/cart-items', {}, u.token);
    expect(res.status).toBe(200);
    const rows = Array.isArray(res.body) ? res.body : res.body.cartItems ?? res.body;
    expect(rows).toHaveLength(2); // was 4 (2 colours x 2 sizes) per line
    expect(rows.map((r: any) => `${r.colorname}/${r.sizename}/${r.quantity}`)).toEqual(['Red/M/1', 'Blue/L/2']);
  });
});
