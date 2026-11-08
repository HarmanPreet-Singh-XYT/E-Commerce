import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';

beforeEach(resetData);

/**
 * These routes were inserting randomUUID() into integer primary keys, so they
 * failed on any database built from ecommerce.sql. Each now lets the sequence
 * assign the ID.
 */
describe('integer primary keys (previously UUIDs)', () => {
  it('adds a cart item and merges quantity on repeat', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const body = { userID: u.userid, productID: p.productid, productPrice: 10, colorID: p.colorid, sizeID: p.sizeid, quantity: 2, cartItemID: 1 };
    expect((await api.post('/api/user/insert/cartitem', body)).status).toBe(200);
    expect((await api.post('/api/user/insert/cartitem', body)).status).toBe(200);
    const rows = (await db.query(`SELECT quantity FROM cartitems WHERE userid = $1`, [u.userid])).rows;
    expect(rows).toEqual([{ quantity: 4 }]);
  });

  it('adds an address through /user/insert/address', async () => {
    const u = await makeUser('customer', false);
    const res = await api.post('/api/user/insert/address', {
      userID: u.userid, addressType: 'Home', userName: 'Adam', contactNumber: '9876543210', addressLine1: '1 Road',
      addressLine2: 'Apt 1', city: 'Town', state: 'ST', country: 'US', postalCode: '123456',
    });
    expect(res.status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM addresses WHERE userid = $1`, [u.userid])).rows[0].n).toBe(1);
  });

  it('creates a product with image, params and a numeric id', async () => {
    const admin = await makeUser('admin', false);
    const res = await api.post('/api/product/create', {
      title: 'TEST Created', description: 'desc', price: 20, discount: 18, stock: 7, tags: 'a,b',
      imgLink: 'https://example.com/i.png', imgAlt: 'alt', isSale: false, isNew: true, isDiscount: false, categoryID: 1,
    }, admin.token);
    expect(res.status).toBe(200);
    expect(Number.isInteger(res.body.productID)).toBe(true);
    const p = (await db.query(`SELECT stock, imgid FROM products WHERE productid = $1`, [res.body.productID])).rows[0];
    expect(p.stock).toBe(7);
    expect(p.imgid).not.toBeNull();
    expect((await db.query(`SELECT 1 FROM productimages WHERE productid = $1 AND isprimary`, [res.body.productID])).rowCount).toBe(1);
  });

  it('adds sizes to productsizes (it used to write to productparams)', async () => {
    const p = await makeProduct();
    const admin = await makeUser('admin', false);
    const res = await api.post('/api/product/create/size', { productID: String(p.productid), sizeName: 'XL', inStock: true }, admin.token);
    expect(res.status).toBe(200);
    expect((await db.query(`SELECT 1 FROM productsizes WHERE productid = $1 AND sizename = 'XL'`, [p.productid])).rowCount).toBe(1);
  });

  it('adds a colour and an extra image', async () => {
    const p = await makeProduct();
    const admin = await makeUser('admin', false);
    expect((await api.post('/api/product/create/color', { productID: String(p.productid), colorName: 'Blue', colorClass: 'bg-blue-500' }, admin.token)).status).toBe(200);
    expect((await api.post('/api/product/create/image', { productID: String(p.productid), imgLink: 'https://example.com/2.png', imgAlt: 'two' }, admin.token)).status).toBe(200);
  });

  it('wishlist add, dedupe and remove', async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const add = { userID: u.userid, productID: p.productid, wishlistItemID: 1 };
    expect((await api.post('/api/user/insert/wishlistitem', add)).status).toBe(200);
    expect((await api.post('/api/user/insert/wishlistitem', add)).body.message).toMatch(/already/i);
    const id = (await db.query(`SELECT wishlistitemid FROM wishlistitems WHERE userid = $1`, [u.userid])).rows[0].wishlistitemid;
    const del = await (await import('supertest')).default((await import('./helpers')).app)
      .delete('/api/user/delete/wishlistitem').set('x-api-secret', process.env.API_SECRET as string).set('x-user-token', u.token).send({ userID: u.userid, wishlistItemID: id });
    expect(del.status).toBe(200);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM wishlistitems WHERE userid = $1`, [u.userid])).rows[0].n).toBe(0);
  });
});

describe('customer order views', () => {
  it('lists a multi-item order once and returns every item in the detail view', async () => {
    const u = await makeUser();
    const a = await makeProduct({ price: 10 });
    const b = await makeProduct({ price: 20 });
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,1,$3,$4),($1,$5,2,$6,$7)`,
      [u.userid, a.productid, a.sizeid, a.colorid, b.productid, b.sizeid, b.colorid]);
    const placed = await api.post('/api/cart-payment-on-delivery/create-order', { userID: u.userid });

    const list = await api.post('/api/user/orders', { userIDToken: u.token });
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ orderid: placed.body.orderid, itemcount: 2 });

    const detail = await api.get(`/api/user/order-detail/${placed.body.orderid}`, u.token);
    expect(detail.status).toBe(200);
    expect(detail.body.data.items).toHaveLength(2);

    const timeline = await api.post('/api/user/orders/timeline', { userIDToken: u.token, orderID: placed.body.orderid });
    expect(timeline.body.history.map((h: any) => h.status)).toEqual(['Confirmed']);
    const stranger = await makeUser();
    expect((await api.post('/api/user/orders/timeline', { userIDToken: stranger.token, orderID: placed.body.orderid })).status).toBe(404);
  });
});
