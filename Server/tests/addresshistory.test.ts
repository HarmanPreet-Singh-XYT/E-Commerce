import { beforeEach, describe, expect, it } from 'vitest';
import { addToCart, api, db, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder } from '../lib/orders';

beforeEach(resetData);

const edit = (userID: number, addressID: number, line1: string) => api.put(`/api/update/user/update/address`, { userID, addressID, addressType: 'Home', userName: 'Test', contactNumber: '1234567890', addressLine1: line1, addressLine2: '', city: 'Testville', state: 'TS', country: 'US', postalCode: '12345' });

describe('address history', () => {
  it('editing an address an order shipped to leaves that order untouched', async () => {
    const u = await makeUser();
    const p = await makeProduct({ variants: false });
    const { orderid } = await placeCodOrder({ userid: u.userid, items: [{ productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }] });
    const old = (await db.query(`SELECT s.addressid FROM shipping s WHERE s.orderid = $1`, [orderid])).rows[0].addressid;

    const res = await edit(u.userid, old, '99 New Street');
    expect(res.status).toBe(200);
    expect(res.body.addressid).not.toBe(old);

    const kept = (await db.query(`SELECT addressline1 FROM addresses WHERE addressid = $1`, [old])).rows[0];
    expect(kept.addressline1).toBe('1 Test St');
    const book = (await api.post('/api/user/addresses', { userID: u.userid })).body;
    expect(book).toHaveLength(1);
    expect(book[0].addressline1).toBe('99 New Street');
    expect(book[0].is_default).toBe(true);
  });

  it('edits in place when no order used the address', async () => {
    const u = await makeUser();
    const id = (await db.query(`SELECT addressid FROM addresses WHERE userid = $1`, [u.userid])).rows[0].addressid;
    const res = await edit(u.userid, id, '5 Plain Road');
    expect(res.status).toBe(200);
    expect(res.body.addressid).toBe(Number(id));
  });

  it('lets the only address be deleted, but not a default that others depend on', async () => {
    const u = await makeUser();
    const id = (await db.query(`SELECT addressid FROM addresses WHERE userid = $1`, [u.userid])).rows[0].addressid;
    const added = await api.post('/api/update/user/insert/address', { userID: u.userid, addressType: 'Work', userName: 'Tess', contactNumber: '1234567890', addressLine1: '2 Work St', addressLine2: '', city: 'Testville', state: 'TS', country: 'US', postalCode: '12345' });
    expect(added.status).toBe(200);
    expect((await api.delete('/api/update/user/delete/address', { userID: u.userid, addressID: id })).status).toBe(400);
    const other = (await db.query(`SELECT addressid FROM addresses WHERE userid = $1 AND NOT is_default`, [u.userid])).rows[0].addressid;
    expect((await api.delete('/api/update/user/delete/address', { userID: u.userid, addressID: other })).status).toBe(200);
    expect((await api.delete('/api/update/user/delete/address', { userID: u.userid, addressID: id })).status).toBe(200);
  });

  it('retires, rather than deletes, an address that past orders used', async () => {
    const u = await makeUser();
    const p = await makeProduct({ variants: false });
    const { orderid } = await placeCodOrder({ userid: u.userid, items: [{ productid: p.productid, colorid: 0, sizeid: 0, quantity: 1 }] });
    const id = (await db.query(`SELECT addressid FROM shipping WHERE orderid = $1`, [orderid])).rows[0].addressid;
    expect((await api.delete('/api/update/user/delete/address', { userID: u.userid, addressID: id })).status).toBe(200);
    expect((await db.query(`SELECT deleted_at FROM addresses WHERE addressid = $1`, [id])).rows[0].deleted_at).not.toBeNull();
  });
});

describe('cart quantity vs stock', () => {
  it('refuses to raise a line above available stock', async () => {
    const u = await makeUser();
    const p = await makeProduct({ stock: 2, variants: false });
    await addToCart(u.userid, p, 2);
    const row = (await db.query(`SELECT cartitemid FROM cartitems WHERE userid = $1`, [u.userid])).rows[0];
    const r = await api.post('/api/update/user/cart-quantity', { cartItemID: row.cartitemid, productID: p.productid, userID: u.userid, action: 'increment' });
    expect(r.status).toBe(409);
    expect((await db.query(`SELECT quantity FROM cartitems WHERE cartitemid = $1`, [row.cartitemid])).rows[0].quantity).toBe(2);
  });
});
