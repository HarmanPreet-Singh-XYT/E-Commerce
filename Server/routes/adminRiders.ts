import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { syncOrderWithDelivery } from '../lib/orders';
import { accountMail } from '../lib/mailer';
import { siteUrl } from '../lib/store';

/** Rider applications, delivery zones and dispatch. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

router.get('/riders', checkSchema({ status: { in: ['query'], optional: true, isIn: { options: [['pending', 'approved', 'rejected', 'suspended']] } } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid status' });
  const status = matchedData(req).status as string | undefined;
  try {
    const rows = (await client.query(
      `SELECT r.*, u.username, u.email,
              (SELECT COUNT(*)::int FROM delivery_assignments a WHERE a.rider_id = r.riderid AND a.status = 'delivered') AS delivered,
              (SELECT COUNT(*)::int FROM delivery_assignments a WHERE a.rider_id = r.riderid AND a.status IN ('assigned','picked_up')) AS active
       FROM riders r JOIN users u ON u.userid = r.userid
       ${status ? 'WHERE r.status = $1' : ''} ORDER BY r.riderid DESC LIMIT 500`, status ? [status] : [])).rows;
    res.json({ riders: rows });
  } catch (err) { fail(res, err); }
});

router.post('/riders/:id/decision', checkSchema({
  id, status: { in: ['body'], isIn: { options: [['approved', 'rejected', 'suspended']] } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid decision' });
  const d = matchedData(req);
  try {
    if (d.status === 'approved') {
      // A rider the dispatcher cannot phone is no use on the road; older applications may predate the required fields.
      const app = (await client.query(`SELECT phone, vehicle FROM riders WHERE riderid = $1`, [d.id])).rows[0];
      if (app && (!String(app.phone ?? '').trim() || !String(app.vehicle ?? '').trim())) {
        return res.status(409).json({ error: 'This application has no phone number or vehicle. Ask the rider to apply again with both before approving.' });
      }
    }
    const r = await client.query(
      `UPDATE riders SET status = $2, decision_note = $3, decided_at = now() WHERE riderid = $1 RETURNING userid, status`, [d.id, d.status, d.note ?? null]);
    if (!r.rowCount) return res.status(404).json({ error: 'Rider not found' });
    const user = (await client.query(`SELECT email FROM users WHERE userid = $1`, [r.rows[0].userid])).rows[0];
    if (user?.email && (d.status === 'approved' || d.status === 'rejected')) {
      await accountMail(`rider_${d.status}`, user.email, d.status === 'approved' ? 'You can start delivering' : 'Rider application update',
        d.status === 'approved'
          ? `<p>Your rider account is active. <a href="${siteUrl()}/rider">Open your deliveries</a></p>`
          : `<p>Your rider application was not approved.${d.note ? ` Note: ${String(d.note)}` : ''}</p>`);
    }
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.get('/delivery-zones', async (_req: Request, res: Response) => {
  try { res.json({ zones: (await client.query(`SELECT * FROM delivery_zones ORDER BY zoneid DESC`)).rows }); } catch (err) { fail(res, err); }
});

router.post('/delivery-zones', checkSchema({
  name: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 80 } } },
  city: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 80 } } },
  postal_prefix: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 12 } } },
  fee: { in: ['body'], optional: true, isFloat: { options: { min: 0, max: 1_000_000 } }, toFloat: true },
  active: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Check the zone details' });
  const d = matchedData(req);
  try {
    const r = await client.query(
      `INSERT INTO delivery_zones (name, city, postal_prefix, fee, active) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [d.name, d.city ?? null, d.postal_prefix ?? null, d.fee ?? 0, d.active ?? true]);
    res.status(201).json({ zone: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/delivery-zones/:id', checkSchema({ id, active: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid zone update' });
  try {
    const r = await client.query(`UPDATE delivery_zones SET active = $2 WHERE zoneid = $1 RETURNING *`, [matchedData(req).id, matchedData(req).active]);
    if (!r.rowCount) return res.status(404).json({ error: 'Zone not found' });
    res.json({ zone: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.delete('/delivery-zones/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try { await client.query(`DELETE FROM delivery_zones WHERE zoneid = $1`, [matchedData(req).id]); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

router.get('/dispatch', async (_req: Request, res: Response) => {
  try {
    const [orders, assignments, riders, zones] = await Promise.all([
      client.query(
        `SELECT o.orderid, o.createdat, o.orderstatus, o.totalamount, p.paymentmethod, p.paymentstatus,
                u.username, u.email, s.username AS ship_name, s.contactnumber AS ship_phone,
                s.addressline1, s.addressline2, s.city, s.state, s.postalcode,
                (SELECT COALESCE(SUM(oi.quantity),0)::int FROM orderitems oi WHERE oi.orderid = o.orderid) AS units
         FROM orders o JOIN payments p ON p.orderid = o.orderid JOIN users u ON u.userid = o.userid
         LEFT JOIN shipping sh ON sh.orderid = o.orderid LEFT JOIN addresses s ON s.addressid = sh.addressid
         WHERE o.orderstatus IN ('Confirmed','Processing','Shipped')
           AND NOT EXISTS (SELECT 1 FROM delivery_assignments a WHERE a.orderid = o.orderid)
         ORDER BY o.orderid DESC LIMIT 100`),
      client.query(
        `SELECT a.*, o.orderstatus, p.paymentmethod, u.username AS rider_name, r.phone AS rider_phone, z.name AS zone_name
         FROM delivery_assignments a JOIN orders o ON o.orderid = a.orderid JOIN payments p ON p.orderid = o.orderid
         JOIN riders r ON r.riderid = a.rider_id JOIN users u ON u.userid = r.userid
         LEFT JOIN delivery_zones z ON z.zoneid = a.zone_id
         ORDER BY a.assignmentid DESC LIMIT 100`),
      client.query(`SELECT r.riderid, r.phone, u.username FROM riders r JOIN users u ON u.userid = r.userid WHERE r.status = 'approved' ORDER BY u.username`),
      client.query(`SELECT zoneid, name, city, fee FROM delivery_zones WHERE active ORDER BY name`),
    ]);
    res.json({ orders: orders.rows, assignments: assignments.rows, riders: riders.rows, zones: zones.rows });
  } catch (err) { fail(res, err); }
});

router.post('/dispatch', checkSchema({
  orderid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  rider_id: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  zone_id: { in: ['body'], optional: { options: { values: 'falsy' } }, isInt: { options: { min: 1 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Choose an order and a rider' });
  const d = matchedData(req);
  try {
    const order = (await client.query(
      `SELECT o.orderid, o.totalamount, p.paymentmethod, p.paymentstatus FROM orders o JOIN payments p ON p.orderid = o.orderid
       WHERE o.orderid = $1 AND o.orderstatus IN ('Confirmed','Processing','Shipped')`, [d.orderid])).rows[0];
    if (!order) return res.status(404).json({ error: 'Open order not found' });
    const rider = (await client.query(`SELECT riderid FROM riders WHERE riderid = $1 AND status = 'approved'`, [d.rider_id])).rows[0];
    if (!rider) return res.status(404).json({ error: 'Approved rider not found' });
    const existing = await client.query(`SELECT 1 FROM delivery_assignments WHERE orderid = $1`, [d.orderid]);
    if (existing.rowCount) return res.status(409).json({ error: 'That order already has a rider' });
    const cash = order.paymentmethod === 'Payment on Delivery' && order.paymentstatus === 'Pending' ? Number(order.totalamount) : 0;
    const r = await client.query(
      `INSERT INTO delivery_assignments (orderid, rider_id, zone_id, cash_due) VALUES ($1,$2,$3,$4) RETURNING *`,
      [d.orderid, d.rider_id, d.zone_id ?? null, cash]);
    res.status(201).json({ assignment: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/assignments/:id', checkSchema({
  id, status: { in: ['body'], isIn: { options: [['assigned', 'picked_up', 'delivered', 'failed']] } },
  cash_collected: { in: ['body'], optional: true, isFloat: { options: { min: 0, max: 10_000_000 } }, toFloat: true },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid assignment update' });
  const d = matchedData(req);
  try {
    const current = (await client.query(`SELECT assignmentid, orderid, status FROM delivery_assignments WHERE assignmentid = $1`, [d.id])).rows[0];
    if (!current) return res.status(404).json({ error: 'Assignment not found' });
    const allowed = current.status === 'assigned' ? ['picked_up', 'failed'] : current.status === 'picked_up' ? ['delivered', 'failed'] : [];
    if (d.status !== current.status && !allowed.includes(d.status as string)) {
      return res.status(409).json({ error: `Cannot move a delivery from ${current.status} to ${d.status}.` });
    }
    if (d.status === 'picked_up' || d.status === 'delivered') {
      await syncOrderWithDelivery(current.orderid, d.status, req.userId);
    }
    const r = await client.query(
      `UPDATE delivery_assignments SET status = $2::varchar, cash_collected = COALESCE($3, cash_collected), note = COALESCE($4, note),
              delivered_at = CASE WHEN $2::text = 'delivered' THEN now() ELSE delivered_at END
       WHERE assignmentid = $1 RETURNING *`, [d.id, d.status, d.cash_collected ?? null, d.note ?? null]);
    res.json({ assignment: r.rows[0] });
  } catch (err) { fail(res, err); }
});

export default router;
