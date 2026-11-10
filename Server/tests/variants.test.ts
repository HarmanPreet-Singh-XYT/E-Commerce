import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder, cancelOrder } from '../lib/orders';

beforeEach(resetData);

const setStock = async (table: 'productsizes' | 'productcolors', id: number, stock: number | null) =>
  db.query(`UPDATE ${table} SET stock = $2 WHERE ${table === 'productsizes' ? 'sizeid' : 'colorid'} = $1`, [id, stock]);
const sizeStock = async (id: number) => (await db.query(`SELECT stock FROM productsizes WHERE sizeid = $1`, [id])).rows[0].stock as number | null;

describe('per-size and per-colour stock', () => {
  it('refuses more than the size has even when the product has plenty, and counts down on purchase', async () => {
    const buyer = await makeUser();
    const p = await makeProduct({ stock: 50 });
    await setStock('productsizes', p.sizeid, 2);
    const line = (quantity: number) => ({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity });
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(3)] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await placeCodOrder({ userid: buyer.userid, items: [line(2)] });
    expect(await sizeStock(p.sizeid)).toBe(0);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(48);
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(1)] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
  });

  it('adds up the same size across lines of one basket', async () => {
    const buyer = await makeUser();
    const p = await makeProduct({ stock: 50 });
    await setStock('productsizes', p.sizeid, 3);
    const line = { productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 2 };
    await expect(placeCodOrder({ userid: buyer.userid, items: [line, line] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    expect(await sizeStock(p.sizeid)).toBe(3);
  });

  it('gives the count back when the order is cancelled, and leaves untracked sizes untracked', async () => {
    const buyer = await makeUser();
    const p = await makeProduct({ stock: 10 });
    const tracked = await makeProduct({ stock: 10 });
    await setStock('productsizes', p.sizeid, 4);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [
      { productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 3 },
      { productid: tracked.productid, colorid: tracked.colorid, sizeid: tracked.sizeid, quantity: 1 }] });
    expect(await sizeStock(p.sizeid)).toBe(1);
    expect(await sizeStock(tracked.sizeid)).toBeNull();
    await cancelOrder(orderid, { requireUserid: buyer.userid });
    expect(await sizeStock(p.sizeid)).toBe(4);
    expect(await sizeStock(tracked.sizeid)).toBeNull();
  });

  it('applies the same rules to colours', async () => {
    const buyer = await makeUser();
    const p = await makeProduct({ stock: 50 });
    await setStock('productcolors', p.colorid, 1);
    const line = (quantity: number) => ({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity });
    await expect(placeCodOrder({ userid: buyer.userid, items: [line(2)] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await placeCodOrder({ userid: buyer.userid, items: [line(1)] });
    const colour = (await db.query(`SELECT stock FROM productcolors WHERE colorid = $1`, [p.colorid])).rows[0].stock;
    expect(colour).toBe(0);
  });

  it('shows a sold-out size as unavailable on the product page', async () => {
    const p = await makeProduct({ stock: 50 });
    await setStock('productsizes', p.sizeid, 0);
    await setStock('productcolors', p.colorid, 0);
    const res = await api.get(`/api/product/${p.productid}`);
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).toContain('"instock":false');
  });

  it('lets a seller set and clear the count through the editing endpoints', async () => {
    const admin = await makeUser('admin');
    const p = await makeProduct({ stock: 20 });
    expect((await api.patch(`/api/admin/sizes/${p.sizeid}`, { stock: 7 }, admin.token)).status).toBe(200);
    expect(await sizeStock(p.sizeid)).toBe(7);
    expect((await api.patch(`/api/admin/sizes/${p.sizeid}`, { name: 'L' }, admin.token)).status).toBe(200);
    expect(await sizeStock(p.sizeid)).toBe(7); // not touched when absent
    expect((await api.patch(`/api/admin/sizes/${p.sizeid}`, { stock: null }, admin.token)).status).toBe(200);
    expect(await sizeStock(p.sizeid)).toBeNull();
    expect((await api.patch(`/api/admin/sizes/${p.sizeid}`, { stock: -1 }, admin.token)).status).toBe(400);
    expect((await api.patch(`/api/admin/colors/${p.colorid}`, { stock: 3 }, admin.token)).status).toBe(200);
    const detail = await api.get(`/api/admin/products/${p.productid}`, admin.token);
    expect(detail.body.colors[0].stock).toBe(3);
  });
});

describe('stock for one colour + size combination', () => {
  const twoByTwo = async () => {
    const p = await makeProduct({ stock: 50 });
    const blue = (await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,'Blue','bg-blue-500') RETURNING colorid`, [p.productid])).rows[0].colorid as number;
    const large = (await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'L',true) RETURNING sizeid`, [p.productid])).rows[0].sizeid as number;
    return { ...p, blue, large };
  };
  const combo = async (colorid: number, sizeid: number) => (await db.query(`SELECT stock FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [colorid, sizeid])).rows[0]?.stock as number | undefined;

  it('counts red/M separately from blue/M and refuses an oversell of one pair only', async () => {
    const admin = await makeUser('admin'); const buyer = await makeUser();
    const p = await twoByTwo();
    expect((await api.put(`/api/admin/products/${p.productid}/variants`, { colorid: p.colorid, sizeid: p.sizeid, stock: 2 }, admin.token)).status).toBe(200);
    const redM = (q: number) => ({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: q });
    const blueM = (q: number) => ({ productid: p.productid, colorid: p.blue, sizeid: p.sizeid, quantity: q });
    await expect(placeCodOrder({ userid: buyer.userid, items: [redM(3)] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await placeCodOrder({ userid: buyer.userid, items: [redM(2), blueM(5)] }); // blue/M has no count of its own
    expect(await combo(p.colorid, p.sizeid)).toBe(0);
    await expect(placeCodOrder({ userid: buyer.userid, items: [redM(1)] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await placeCodOrder({ userid: buyer.userid, items: [{ ...redM(1), sizeid: p.large }] }); // red/L is not counted
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [p.productid])).rows[0].stock).toBe(50 - 2 - 5 - 1);
  });

  it('gives the count back on cancellation and lets the count be cleared', async () => {
    const admin = await makeUser('admin'); const buyer = await makeUser();
    const p = await twoByTwo();
    await api.put(`/api/admin/products/${p.productid}/variants`, { colorid: p.blue, sizeid: p.large, stock: 4 }, admin.token);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: p.blue, sizeid: p.large, quantity: 3 }] });
    expect(await combo(p.blue, p.large)).toBe(1);
    await cancelOrder(orderid, { requireUserid: buyer.userid });
    expect(await combo(p.blue, p.large)).toBe(4);
    expect((await api.put(`/api/admin/products/${p.productid}/variants`, { colorid: p.blue, sizeid: p.large, stock: null }, admin.token)).status).toBe(200);
    expect(await combo(p.blue, p.large)).toBeUndefined();
  });

  it('reports sold-out pairs on the product page and in the editor, and validates input', async () => {
    const admin = await makeUser('admin');
    const p = await twoByTwo();
    const put = (b: object) => api.put(`/api/admin/products/${p.productid}/variants`, b, admin.token);
    expect((await put({ colorid: p.colorid, sizeid: p.large, stock: 0 })).status).toBe(200);
    expect((await put({ colorid: p.colorid, sizeid: p.sizeid, stock: 5 })).status).toBe(200);
    expect((await api.get(`/api/product/${p.productid}`)).body.data.soldOut).toEqual([[p.colorid, p.large]]);
    expect((await api.get(`/api/admin/products/${p.productid}`, admin.token)).body.variants).toHaveLength(2);
    expect((await put({ colorid: p.colorid, sizeid: p.sizeid, stock: -1 })).status).toBe(400);
    expect((await put({ colorid: p.colorid, sizeid: p.sizeid })).status).toBe(400);
    const other = await makeProduct();
    expect((await put({ colorid: other.colorid, sizeid: p.sizeid, stock: 1 })).status).toBe(404); // someone else's colour
  });

  it('keeps sellers to their own products', async () => {
    const admin = await makeUser('admin'); const a = await makeUser(); const b = await makeUser();
    const sa = await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST A' }, a.token);
    const sb = await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST B' }, b.token);
    for (const s of [sa, sb]) await api.post(`/api/admin/sellers/${s.body.seller_id}/status`, { status: 'approved' }, admin.token);
    const p = await makeProduct({ sellerId: sa.body.seller_id });
    const body = { colorid: p.colorid, sizeid: p.sizeid, stock: 3 };
    expect((await api.put(`/api/seller/products/${p.productid}/variants`, body, b.token)).status).toBe(404);
    expect((await api.put(`/api/seller/products/${p.productid}/variants`, body, a.token)).status).toBe(200);
  });

  describe('when creating the product', () => {
    const base = async () => ({ title: 'TEST Combo', description: 'd', categoryID: (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid, price: 20, discount: 20, stock: 30, images: [{ link: 'https://example.com/a.png', alt: 'a' }],
      colors: [{ name: 'Red', class: 'bg-red-500', stock: 12 }, { name: 'Blue', class: 'bg-blue-500' }], sizes: [{ name: 'M', stock: 9 }, { name: 'L' }] });

    it('saves colour, size and pairing counts in one go', async () => {
      const admin = await makeUser('admin');
      const r = await api.post('/api/admin/products', { ...(await base()), variants: [{ color: 0, size: 0, stock: 4 }, { color: 1, size: 1, stock: 0 }] }, admin.token);
      expect(r.status).toBe(201);
      const d = (await api.get(`/api/admin/products/${r.body.productid}`, admin.token)).body;
      expect(d.colors.map((c: any) => [c.colorname, c.stock])).toEqual([['Red', 12], ['Blue', null]]);
      expect(d.sizes.map((x: any) => [x.sizename, x.stock])).toEqual([['M', 9], ['L', null]]);
      const names = (id: number, list: any[], key: string, nameKey: string) => list.find(x => x[key] === id)[nameKey];
      expect(d.variants.map((v: any) => [names(v.colorid, d.colors, 'colorid', 'colorname'), names(v.sizeid, d.sizes, 'sizeid', 'sizename'), v.stock]).sort()).toEqual([['Blue', 'L', 0], ['Red', 'M', 4]]);
    });

    it('lets a seller do the same, and refuses a pairing that points at nothing', async () => {
      const admin = await makeUser('admin'); const u = await makeUser();
      const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: 'TEST Combo Shop' }, u.token);
      await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
      const ok = await api.post('/api/seller/products', { ...(await base()), variants: [{ color: 1, size: 0, stock: 2 }] }, u.token);
      expect(ok.status).toBe(201);
      expect((await db.query(`SELECT stock FROM product_variants WHERE productid = $1`, [ok.body.productid])).rows[0].stock).toBe(2);
      const before = (await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE title = 'TEST Combo'`)).rows[0].n;
      expect((await api.post('/api/seller/products', { ...(await base()), variants: [{ color: 5, size: 0, stock: 2 }] }, u.token)).status).toBe(400);
      expect((await api.post('/api/seller/products', { ...(await base()), variants: [{ color: 0, size: 0, stock: -1 }] }, u.token)).status).toBe(400);
      expect((await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE title = 'TEST Combo'`)).rows[0].n).toBe(before); // nothing half-created
    });
  });
});

describe('a price for one colour + size pairing', () => {
  const setup = async () => {
    const admin = await makeUser('admin'); const buyer = await makeUser();
    const p = await makeProduct({ stock: 20, price: 30 }); // selling price 30
    const xl = (await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'XL',true) RETURNING sizeid`, [p.productid])).rows[0].sizeid as number;
    return { admin, buyer, p, xl };
  };
  const put = (admin: { token: string }, pid: number, body: object) => api.put(`/api/admin/products/${pid}/variants`, body, admin.token);

  it('is charged at checkout and recorded on the order, while other pairings keep the normal price', async () => {
    const { admin, buyer, p, xl } = await setup();
    expect((await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: 36.5 })).status).toBe(200);
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: xl, quantity: 2 }, { productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1 }] });
    const items = (await db.query(`SELECT sizeid, unit_price FROM orderitems WHERE orderid = $1 ORDER BY orderitemid`, [orderid])).rows;
    expect(items.map(i => [i.sizeid, Number(i.unit_price)])).toEqual([[xl, 36.5], [p.sizeid, 30]]);
    expect(Number((await db.query(`SELECT subtotal FROM orders WHERE orderid = $1`, [orderid])).rows[0].subtotal)).toBe(36.5 * 2 + 30);
  });

  it('shows in the product page data and in the cart', async () => {
    const { admin, buyer, p, xl } = await setup();
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: 41 });
    expect((await api.get(`/api/product/${p.productid}`)).body.data.variantPrices).toEqual([[p.colorid, xl, 41]]);
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,1,$3,$4), ($1,$2,1,$5,$4)`, [buyer.userid, p.productid, xl, p.colorid, p.sizeid]);
    const cart = await api.post('/api/user/cart-items', { userID: buyer.userid }, buyer.token);
    const prices = (cart.body.cart ?? cart.body.data ?? cart.body).map?.((c: any) => Number(c.discount)).sort((a: number, b: number) => a - b);
    expect(prices).toEqual([30, 41]);
  });

  it('is independent of the stock count, and the pairing disappears when both are cleared', async () => {
    const { admin, p, xl } = await setup();
    const row = async () => (await db.query(`SELECT stock, price FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [p.colorid, xl])).rows[0];
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: 33 });
    expect(await row()).toMatchObject({ stock: null, price: '33.00' });
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, stock: 4 });
    expect(await row()).toMatchObject({ stock: 4, price: '33.00' });
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: null });
    expect(await row()).toMatchObject({ stock: 4, price: null });
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, stock: null });
    expect(await row()).toBeUndefined();
    expect((await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: -1 })).status).toBe(400);
    expect((await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: 'free' })).status).toBe(400);
  });

  it('a price-only pairing is not treated as sold out, and a priced and counted one still counts down', async () => {
    const { admin, buyer, p, xl } = await setup();
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, price: 40 });
    await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: xl, quantity: 3 }] }); // no count: product stock only
    await put(admin, p.productid, { colorid: p.colorid, sizeid: xl, stock: 2 });
    await expect(placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: xl, quantity: 3 }] })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await placeCodOrder({ userid: buyer.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: xl, quantity: 2 }] });
    expect((await db.query(`SELECT stock FROM product_variants WHERE sizeid = $1`, [xl])).rows[0].stock).toBe(0);
  });

  it('can be set while creating the product', async () => {
    const admin = await makeUser('admin');
    const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0].categoryid;
    const r = await api.post('/api/admin/products', { title: 'TEST Priced', description: 'd', categoryID: cat, price: 20, discount: 20, stock: 9, images: [{ link: 'https://example.com/a.png', alt: 'a' }], colors: [{ name: 'Red', class: 'bg-red-500' }], sizes: [{ name: 'S' }, { name: 'L' }], variants: [{ color: 0, size: 1, price: 24.5 }, { color: 0, size: 0 }] }, admin.token);
    expect(r.status).toBe(201);
    const rows = (await db.query(`SELECT stock, price FROM product_variants WHERE productid = $1`, [r.body.productid])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stock: null, price: '24.50' });
  });
});

