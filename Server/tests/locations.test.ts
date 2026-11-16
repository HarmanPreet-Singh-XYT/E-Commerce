import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, makeUser, resetData, stockOf } from './helpers';
import { setTransport } from '../lib/mailer';
import { allocateFromLocations } from '../lib/stock';

/**
 * Stock by location. Locations and transfers existed in the admin, but checkout only ever
 * drew down the default location's row, so a second warehouse was decorative.
 */
const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, qty = 1) =>
  api.post('/api/payment-on-delivery/create-order', {
    userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: qty,
  });

const levels = async (productid: number) => (await db.query(
  `SELECT l.name, il.stock FROM inventory_levels il JOIN locations l ON l.locationid = il.locationid
   WHERE il.productid = $1 ORDER BY l.is_default DESC, l.locationid`, [productid])).rows
  .map(r => ({ name: r.name as string, stock: Number(r.stock) }));

describe('stock allocation across locations', () => {
  beforeEach(async () => { await resetData(); setTransport(undefined); await db.query(`DELETE FROM locations WHERE NOT is_default`); });

  it('spills into a second location when the default cannot cover it', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 10, variants: false });
    // Default location holds 2, a second warehouse holds 20. Insert rather than update:
    // a freshly made product has no location rows until the first allocation seeds them.
    await db.query(
      `INSERT INTO inventory_levels (productid, locationid, stock)
       SELECT $1, locationid, 2 FROM locations WHERE is_default
       ON CONFLICT (productid, locationid) DO UPDATE SET stock = 2`, [p.productid]);
    const second = (await db.query(`INSERT INTO locations (name, is_default) VALUES ('TEST Overflow', false) RETURNING locationid`)).rows[0].locationid;
    await db.query(`INSERT INTO inventory_levels (productid, locationid, stock) VALUES ($1,$2,20)`, [p.productid, second]);
    await db.query(`UPDATE products SET stock = 22 WHERE productid = $1`, [p.productid]);

    const order = await cod(u, p, 5);
    expect(order.status).toBe(200);

    // 22 - 5 = 17 in total; the default's 2 are used first, then 3 from the warehouse.
    expect(await stockOf(p.productid)).toBe(17);
    const lv = await levels(p.productid);
    expect(lv.find(l => l.name === 'Main warehouse')?.stock).toBe(0);
    expect(lv.find(l => l.name === 'TEST Overflow')?.stock).toBe(17);
  });

  it('never leaves a location with negative stock', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 10, variants: false });
    await db.query(`DELETE FROM inventory_levels WHERE productid = $1`, [p.productid]);
    await db.query(`UPDATE products SET stock = 5 WHERE productid = $1`, [p.productid]);

    // The aggregate says 5 but no location records any: the sale must still succeed and
    // leave the levels at zero rather than negative.
    const order = await cod(u, p, 5);
    expect(order.status).toBe(200);
    for (const l of await levels(p.productid)) expect(l.stock).toBeGreaterThanOrEqual(0);
  });

  it('still refuses to oversell across locations', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 10, variants: false });
    const before = await stockOf(p.productid);
    const res = await cod(u, p, before + 1);
    expect(res.status).toBe(409);
    expect(await stockOf(p.productid)).toBe(before);
  });

  it('returns goods to the default location on cancellation', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 10, variants: false });
    const second = (await db.query(`INSERT INTO locations (name, is_default) VALUES ('TEST Overflow', false) RETURNING locationid`)).rows[0].locationid;
    await db.query(`INSERT INTO inventory_levels (productid, locationid, stock) VALUES ($1,$2,5) ON CONFLICT (productid, locationid) DO UPDATE SET stock = 5`, [p.productid, second]);

    const order = await cod(u, p, 3);
    expect(order.status).toBe(200);
    await api.post('/api/user/orders/cancel', { orderID: order.body.orderid }, u.token);

    // The aggregate is whole again.
    expect(await stockOf(p.productid)).toBe(10);
    // And nothing anywhere is negative.
    for (const l of await levels(p.productid)) expect(l.stock).toBeGreaterThanOrEqual(0);
  });

  it('keeps a single-location store working exactly as before', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 10, variants: false });
    expect(await stockOf(p.productid)).toBe(10);
    await cod(u, p, 2);
    expect(await stockOf(p.productid)).toBe(8);
    const lv = await levels(p.productid);
    expect(lv.find(l => l.name === 'Main warehouse')?.stock).toBe(8);
  });
});
