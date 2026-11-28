import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { requireUser } from '../lib/auth';
import { toHttp } from '../lib/errors';
import { syncOrderWithDelivery } from '../lib/orders';

/** Rider sign-up and the rider's own deliveries. Mounted at /rider. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

router.get('/me', requireUser, async (req: Request, res: Response) => {
  try {
    const rider = (await client.query(`SELECT r.*, u.username, u.email FROM riders r JOIN users u ON u.userid = r.userid WHERE r.userid = $1`, [req.userId])).rows[0];
    if (!rider) return res.json({ rider: null });
    const assignments = ['approved'].includes(rider.status)
      ? (await client.query(
        `SELECT a.*, o.totalamount, o.orderstatus, p.paymentmethod,
                s.username AS ship_name, s.contactnumber AS ship_phone, s.addressline1, s.addressline2, s.city, s.state, s.country, s.postalcode, sh.trackingnumber
         FROM delivery_assignments a JOIN orders o ON o.orderid = a.orderid
         JOIN payments p ON p.orderid = a.orderid
         LEFT JOIN shipping sh ON sh.orderid = a.orderid LEFT JOIN addresses s ON s.addressid = sh.addressid
         WHERE a.rider_id = $1 ORDER BY a.assignmentid DESC LIMIT 100`, [rider.riderid])).rows
      : [];
    res.json({ rider, assignments });
  } catch (err) { fail(res, err); }
});

router.post('/apply', requireUser, checkSchema({
  phone: { in: ['body'], isString: true, trim: true, matches: { options: [/^\+?[0-9][0-9 ()-]{5,30}$/] }, errorMessage: 'Enter a valid phone number' },
  vehicle: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 40 } }, errorMessage: 'Say what vehicle you will use' },
  payout_details: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 1000 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: validationResult(req).array()[0]?.msg === 'Invalid value' ? 'Check the details and try again.' : String(validationResult(req).array()[0]?.msg) });
  const d = matchedData(req);
  try {
    const existing = (await client.query(`SELECT status FROM riders WHERE userid = $1`, [req.userId])).rows[0];
    if (existing && existing.status !== 'rejected') return res.status(409).json({ error: 'You already have a rider application.' });
    const r = existing
      ? await client.query(`UPDATE riders SET status = 'pending', phone = COALESCE($2, phone), vehicle = COALESCE($3, vehicle), payout_details = COALESCE($4, payout_details), decision_note = NULL, applied_at = now(), decided_at = NULL WHERE userid = $1 RETURNING *`, [req.userId, d.phone ?? null, d.vehicle ?? null, d.payout_details ?? null])
      : await client.query(`INSERT INTO riders (userid, phone, vehicle, payout_details) VALUES ($1,$2,$3,$4) RETURNING *`, [req.userId, d.phone ?? null, d.vehicle ?? null, d.payout_details ?? null]);
    res.status(201).json({ rider: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.patch('/assignments/:id', requireUser, checkSchema({
  id, status: { in: ['body'], isIn: { options: [['picked_up', 'delivered', 'failed']] } },
  cash_collected: { in: ['body'], optional: { options: { values: 'falsy' } }, isFloat: { options: { min: 0, max: 10_000_000 } }, toFloat: true },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid delivery update' });
  const d = matchedData(req);
  try {
    const rider = (await client.query(`SELECT riderid, status FROM riders WHERE userid = $1`, [req.userId])).rows[0];
    if (!rider || rider.status !== 'approved') return res.status(403).json({ error: 'Your rider account is not active.' });
    const current = (await client.query(`SELECT * FROM delivery_assignments WHERE assignmentid = $1 AND rider_id = $2`, [d.id, rider.riderid])).rows[0];
    if (!current) return res.status(404).json({ error: 'Delivery not found' });
    const next = d.status as string;
    const allowed = current.status === 'assigned' ? ['picked_up', 'failed'] : current.status === 'picked_up' ? ['delivered', 'failed'] : [];
    if (!allowed.includes(next)) return res.status(409).json({ error: `Cannot move this delivery from ${current.status} to ${next}.` });
    // The order follows its delivery, and goes first: if it cannot (e.g. it was cancelled) the delivery must not move either.
    if (next === 'picked_up' || next === 'delivered') await syncOrderWithDelivery(current.orderid, next, req.userId);
    const collected = next === 'delivered' ? Math.min(Number(current.cash_due), Number(d.cash_collected ?? current.cash_due)) : Number(current.cash_collected);
    await client.query(
      `UPDATE delivery_assignments SET status = $2::varchar, cash_collected = $3, note = COALESCE($4, note), delivered_at = CASE WHEN $2::text = 'delivered' THEN now() ELSE delivered_at END WHERE assignmentid = $1`,
      [current.assignmentid, next, collected, d.note ?? null]);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
