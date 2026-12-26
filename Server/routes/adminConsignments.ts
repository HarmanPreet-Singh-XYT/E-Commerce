import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { renderLabelPdf } from '../lib/label';

/** Consignment status and printable labels. Mounted inside the admin router (auth + audit already apply). */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };

router.patch('/consignments/:id', checkSchema({
  id,
  status: { in: ['body'], optional: true, isIn: { options: [['pending', 'ready', 'shipped', 'delivered', 'cancelled']] } },
  carrier: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 30 } } },
  trackingnumber: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { min: 3, max: 100 } } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const b = req.body ?? {};
  if (d.status) {
    const cur = (await client.query(`SELECT status FROM consignments WHERE consignmentid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Consignment not found' });
    const next: Record<string, string[]> = {
      pending: ['ready', 'shipped', 'delivered', 'cancelled'],
      ready: ['shipped', 'delivered', 'cancelled'],
      shipped: ['delivered', 'cancelled'],
      delivered: [], cancelled: [],
    };
    if (d.status !== cur.status && !(next[cur.status] ?? []).includes(d.status as string)) {
      return res.status(409).json({ error: `Cannot move a consignment from ${cur.status} to ${d.status}.` });
    }
  }
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  if (d.status) { args.push(d.status); sets.push(`status = $${args.length}`); }
  if (d.status === 'shipped') sets.push('shippedat = COALESCE(shippedat, now())');
  if (d.status === 'delivered') { sets.push('shippedat = COALESCE(shippedat, now())'); sets.push('deliveredat = now()'); }
  if (b.carrier !== undefined) { args.push(d.carrier ?? null); sets.push(`carrier = $${args.length}`); }
  if (b.trackingnumber !== undefined) { args.push(d.trackingnumber ?? null); sets.push(`trackingnumber = $${args.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE consignments SET ${sets.join(', ')} WHERE consignmentid = $1 RETURNING consignmentid, status, carrier, trackingnumber`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Consignment not found' });
    res.json({ consignment: r.rows[0] });
  } catch (err) { fail(res, err); }
});

router.get('/consignments/:id/label', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const cid = matchedData(req).id as number;
  try {
    const c = (await client.query(
      `SELECT c.consignmentid, c.orderid, c.carrier, c.trackingnumber, s.company_name AS seller,
              a.username AS to_name, a.addressline1, a.addressline2, a.city, a.state, a.postalcode, a.country
       FROM consignments c
       LEFT JOIN sellers s ON s.seller_id = c.seller_id
       LEFT JOIN shipping sh ON sh.orderid = c.orderid
       LEFT JOIN addresses a ON a.addressid = sh.addressid
       WHERE c.consignmentid = $1`, [cid])).rows[0];
    if (!c) return res.status(404).json({ error: 'Consignment not found' });
    const items = (await client.query(
      `SELECT pr.title, oi.quantity FROM consignment_items ci
       JOIN orderitems oi ON oi.orderitemid = ci.orderitemid
       JOIN products pr ON pr.productid = oi.productid
       WHERE ci.consignmentid = $1 ORDER BY ci.orderitemid`, [cid])).rows;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="label-${cid}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    renderLabelPdf({
      consignmentid: c.consignmentid, orderid: c.orderid, seller: c.seller, carrier: c.carrier, trackingnumber: c.trackingnumber,
      to: c.addressline1 ? { name: c.to_name, line1: c.addressline1, line2: c.addressline2, city: c.city, state: c.state, postalcode: c.postalcode, country: c.country } : null,
      items,
    }).pipe(res);
  } catch (err) { fail(res, err); }
});

export default router;
