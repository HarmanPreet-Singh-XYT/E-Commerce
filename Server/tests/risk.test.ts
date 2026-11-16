import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, makeUser, resetData, stockOf } from './helpers';
import { setTransport } from '../lib/mailer';
import { assessOrder, recordRisk } from '../lib/risk';

/**
 * Order risk. There were no fraud controls at all: velocity abuse, repeated failed
 * payments and several accounts sharing one address went unnoticed until settlement.
 * The score must be explainable, and must never cancel an order by itself.
 */
const cod = (u: { userid: number }, p: { productid: number; colorid: number; sizeid: number }, qty = 1) =>
  api.post('/api/payment-on-delivery/create-order', {
    userid: u.userid, productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: qty,
  });

/** Makes a fresh-looking account old, so age rules stop firing in tests about other rules. */
const ageAccount = (userid: number, days: number) =>
  db.query(`UPDATE users SET createdat = LOCALTIMESTAMP - make_interval(days => $2) WHERE userid = $1`, [userid, days]);

const place = async (price = 20, qty = 1) => {
  const u = await makeUser('customer');
  const p = await makeProduct({ price, variants: false });
  const o = await cod(u, p, qty);
  return { u, p, orderid: o.body.orderid as number };
};

describe('order risk scoring', () => {
  beforeEach(async () => {
    await resetData();
    setTransport(undefined);
    await db.query(`DELETE FROM order_risk`);
    await db.query(`DELETE FROM payment_attempts`);
  });

  it('scores a calm first order from an established account as low risk', async () => {
    const u = await makeUser('customer');
    await ageAccount(u.userid, 90);
    const p = await makeProduct({ price: 20, variants: false });
    const o = await cod(u, p);
    const res = await assessOrder(db as never, o.body.orderid);
    expect(res.level).toBe('low');
    expect(res.hold).toBe(false);
    expect(res.reasons).toEqual([]);
  });

  it('flags a brand-new account placing a large order', async () => {
    const { orderid } = await place(400);
    const res = await assessOrder(db as never, orderid);
    expect(res.reasons.some(r => /new account/i.test(r))).toBe(true);
    expect(res.score).toBeGreaterThan(0);
  });

  it('raises the score for a burst of orders', async () => {
    const u = await makeUser('customer');
    await ageAccount(u.userid, 90);
    const p = await makeProduct({ price: 20, variants: false });
    const first = await cod(u, p);
    for (let i = 0; i < 5; i++) await cod(u, p);
    const res = await assessOrder(db as never, first.body.orderid);
    expect(res.reasons.some(r => /orders in the last hour/i.test(r))).toBe(true);
  });

  it('counts repeated failed payments', async () => {
    const { u, orderid } = await place();
    await ageAccount(u.userid, 90);
    for (let i = 0; i < 5; i++) {
      await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',50)`, [u.userid]);
    }
    const res = await assessOrder(db as never, orderid);
    expect(res.reasons.some(r => /failed payments/i.test(r))).toBe(true);
  });

  it('notices several accounts sharing one delivery address', async () => {
    const p = await makeProduct({ price: 20, variants: false });
    const users: { userid: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const u = await makeUser('customer');
      await ageAccount(u.userid, 60);
      // The same delivery address, entered by different accounts.
      await db.query(`UPDATE addresses SET addressline1 = '1 Shared Street', postalcode = '90210' WHERE userid = $1`, [u.userid]);
      users.push(u);
      await cod(u, p);
    }
    const last = (await db.query(`SELECT orderid FROM orders ORDER BY orderid DESC LIMIT 1`)).rows[0].orderid;
    const res = await assessOrder(db as never, last);
    expect(res.reasons.some(r => /same address/i.test(r))).toBe(true);
  });

  it('caps the score at 100 and marks a very bad order high risk', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 500, variants: false });
    for (let i = 0; i < 6; i++) {
      await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',500)`, [u.userid]);
    }
    const o = await cod(u, p);
    const res = await assessOrder(db as never, o.body.orderid);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.level).toBe('high');
    expect(res.hold).toBe(true);
  });

  it('records the score and holds the order when it passes the threshold', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 500, variants: false });
    for (let i = 0; i < 6; i++) {
      await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',500)`, [u.userid]);
    }
    const o = await cod(u, p);
    const result = await recordRisk(db as never, o.body.orderid);
    expect(result?.hold).toBe(true);
    const row = (await db.query(`SELECT held_at, hold_reason FROM orders WHERE orderid = $1`, [o.body.orderid])).rows[0];
    expect(row.held_at).not.toBeNull();
    expect(row.hold_reason).toMatch(/risk score/i);
    const risk = (await db.query(`SELECT score, level, reasons FROM order_risk WHERE orderid = $1`, [o.body.orderid])).rows[0];
    expect(risk.level).toBe('high');
    expect(risk.reasons.length).toBeGreaterThan(0);
  });

  it('blocks a held order from being shipped', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 500, variants: false });
    for (let i = 0; i < 6; i++) await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',500)`, [u.userid]);
    const o = await cod(u, p);
    await recordRisk(db as never, o.body.orderid);

    // A seller trying to ship it is refused.
    const sellerUser = await makeUser('customer', false);
    await db.query(`INSERT INTO sellers (userid, company_name, status) VALUES ($1,'TEST Seller','approved')`, [sellerUser.userid]);
    const sellerId = (await db.query(`SELECT seller_id FROM sellers WHERE userid = $1`, [sellerUser.userid])).rows[0].seller_id;
    await db.query(`UPDATE products SET seller_id = $2 WHERE productid = $1`, [p.productid, sellerId]);
    await db.query(`UPDATE orderitems SET seller_id = $2 WHERE orderid = $1`, [o.body.orderid, sellerId]);

    const { shipSellerItems } = await import('../lib/fulfilment');
    await expect(shipSellerItems(sellerId, o.body.orderid, { trackingnumber: 'X1' })).rejects.toThrow(/on hold/i);
    // Stock is untouched by the refused shipment.
    expect(await stockOf(p.productid)).toBe(9);
  });

  it('lets an admin release a held order, after which it can ship', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 500, variants: false });
    for (let i = 0; i < 6; i++) await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',500)`, [u.userid]);
    const o = await cod(u, p);
    await recordRisk(db as never, o.body.orderid);

    const a = await makeUser('admin', false);
    const res = await api.post(`/api/admin/risk/${o.body.orderid}/review`, { decision: 'approve', note: 'called the customer' }, a.token);
    expect(res.status).toBe(200);
    const row = (await db.query(`SELECT held_at FROM orders WHERE orderid = $1`, [o.body.orderid])).rows[0];
    expect(row.held_at).toBeNull();
  });

  it('lists held orders for the admin', async () => {
    const u = await makeUser('customer');
    const p = await makeProduct({ price: 500, variants: false });
    for (let i = 0; i < 6; i++) await db.query(`INSERT INTO payment_attempts (userid, outcome, amount) VALUES ($1,'failed',500)`, [u.userid]);
    const o = await cod(u, p);
    await recordRisk(db as never, o.body.orderid);

    const a = await makeUser('admin', false);
    const list = await api.get('/api/admin/risk?held=true', a.token);
    expect(list.status).toBe(200);
    expect(list.body.heldCount).toBeGreaterThanOrEqual(1);
    expect(list.body.orders.map((x: any) => x.orderid)).toContain(o.body.orderid);
  });

  it('never lets a scoring failure break the order it scored', async () => {
    const { orderid } = await place();
    // A order id that does not exist, and a broken table name would be worse: the call
    // must swallow the problem rather than throw.
    await db.query(`ALTER TABLE order_risk RENAME TO order_risk_hidden`);
    try {
      const result = await recordRisk(db as never, orderid);
      expect(result).toBeNull();
    } finally {
      await db.query(`ALTER TABLE order_risk_hidden RENAME TO order_risk`);
    }
  });

  it('is admin-only', async () => {
    const u = await makeUser('customer', false);
    expect((await api.get('/api/admin/risk', u.token)).status).toBe(403);
  });
});
