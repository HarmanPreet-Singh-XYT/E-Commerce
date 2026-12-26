import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import {
  addDraftItem, convertDraft, loadDraft, quoteDraft, refreshDraftTotal, removeDraftItem, setDraftItemQuantity,
} from '../lib/draftOrders';
import { placeCodOrder } from '../lib/orders';

/** Draft orders. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();
const id = { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const };

router.get('/drafts', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['open', 'converted', 'cancelled']] } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Invalid filter' });
  const d = matchedData(req);
  const args: unknown[] = [];
  let where = '';
  if (d.status) { args.push(d.status); where = `WHERE d.status = $${args.length}`; }
  try {
    const drafts = (await client.query(
      `SELECT d.draftid, d.userid, COALESCE(u.email, d.email) AS contact, u.username, d.note, d.payment_terms,
              d.status, d.quoted_total, d.quoted_at, d.converted_orderid, d.createdat,
              (SELECT count(*)::int FROM draft_order_items i WHERE i.draftid = d.draftid) AS line_count,
              (SELECT COALESCE(sum(i.quantity),0)::int FROM draft_order_items i WHERE i.draftid = d.draftid) AS unit_count
       FROM draft_orders d LEFT JOIN users u ON u.userid = d.userid
       ${where} ORDER BY d.createdat DESC LIMIT 200`, args)).rows;
    res.json({ drafts });
  } catch (err) { fail(res, err); }
});

router.get('/drafts/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const loaded = await loadDraft(client, matchedData(req).id as number);
    if (!loaded) return res.status(404).json({ error: 'Draft not found' });
    // Price it live rather than trusting the stored total: the catalogue may have moved.
    const pricing = loaded.draft.status === 'open' ? await quoteDraft(client, loaded.draft) : null;
    res.json({ ...loaded, pricing });
  } catch (err) { fail(res, err); }
});

router.post('/drafts', checkSchema({
  userid: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 1 } }, toInt: true },
  email: { in: ['body'], optional: { options: { values: 'falsy' } }, isEmail: true, trim: true, normalizeEmail: true },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 2000 } } },
  paymentTerms: { in: ['body'], optional: true, isIn: { options: [['cod', 'invoice', 'card_link']] } },
  couponCode: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 50 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Enter a valid customer or email.' });
  const d = matchedData(req);
  if (!d.userid && !d.email) return res.status(400).json({ error: 'Choose a customer, or give an email address for this draft.' });
  try {
    if (d.userid) {
      const exists = (await client.query(`SELECT 1 FROM users WHERE userid = $1 AND NOT is_guest AND deleted_at IS NULL`, [d.userid])).rowCount;
      if (!exists) return res.status(404).json({ error: 'Customer not found' });
    }
    const row = (await client.query(
      `INSERT INTO draft_orders (userid, email, note, payment_terms, coupon_code, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING draftid`,
      [d.userid ?? null, d.email ?? null, d.note ?? null, d.paymentTerms ?? 'cod', d.couponCode ?? null, req.adminId ?? null])).rows[0];
    res.status(201).json(await loadDraft(client, row.draftid));
  } catch (err) { fail(res, err); }
});

router.patch('/drafts/:id', checkSchema({
  id,
  userid: { in: ['body'], optional: true, isInt: { options: { min: 1 } }, toInt: true },
  note: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 2000 } } },
  paymentTerms: { in: ['body'], optional: true, isIn: { options: [['cod', 'invoice', 'card_link']] } },
  couponCode: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 50 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const cur = (await client.query(`SELECT status FROM draft_orders WHERE draftid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Draft not found' });
    if (cur.status !== 'open') return res.status(409).json({ error: 'Only an open draft can be changed.' });
    // couponCode is only touched when the request actually includes it, so editing a note
    // cannot silently wipe the draft's coupon.
    const hasCoupon = d.couponCode !== undefined;
    await client.query(
      `UPDATE draft_orders SET userid = COALESCE($2, userid), note = COALESCE($3, note),
              payment_terms = COALESCE($4, payment_terms),
              coupon_code = CASE WHEN $5::boolean THEN $6 ELSE coupon_code END, updatedat = now()
       WHERE draftid = $1`,
      [d.id, d.userid ?? null, d.note ?? null, d.paymentTerms ?? null, hasCoupon, hasCoupon && d.couponCode !== '' ? d.couponCode : null]);
    await refreshDraftTotal(client, d.id as number);
    res.json(await loadDraft(client, d.id as number));
  } catch (err) { fail(res, err); }
});

router.post('/drafts/:id/items', checkSchema({
  id,
  productid: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  colorid: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 0 } }, toInt: true },
  sizeid: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 0 } }, toInt: true },
  quantity: { in: ['body'], optional: true, isInt: { options: { min: 1, max: 99 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const cur = (await client.query(`SELECT status FROM draft_orders WHERE draftid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Draft not found' });
    if (cur.status !== 'open') return res.status(409).json({ error: 'Only an open draft can be changed.' });
    const prod = (await client.query(`SELECT 1 FROM products WHERE productid = $1 AND archived_at IS NULL`, [d.productid])).rowCount;
    if (!prod) return res.status(404).json({ error: 'Product not found' });
    await addDraftItem(d.id as number, { productid: d.productid, colorid: d.colorid ?? null, sizeid: d.sizeid ?? null, quantity: d.quantity ?? 1 });
    res.status(201).json(await loadDraft(client, d.id as number));
  } catch (err) { fail(res, err); }
});

router.patch('/drafts/:id/items/:itemid', checkSchema({
  id,
  itemid: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
  quantity: { in: ['body'], isInt: { options: { min: 0, max: 99 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const cur = (await client.query(`SELECT status FROM draft_orders WHERE draftid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Draft not found' });
    if (cur.status !== 'open') return res.status(409).json({ error: 'Only an open draft can be changed.' });
    await setDraftItemQuantity(d.id as number, d.itemid as number, d.quantity as number);
    res.json(await loadDraft(client, d.id as number));
  } catch (err) { fail(res, err); }
});

router.delete('/drafts/:id/items/:itemid', checkSchema({
  id, itemid: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const cur = (await client.query(`SELECT status FROM draft_orders WHERE draftid = $1`, [d.id])).rows[0];
    if (!cur) return res.status(404).json({ error: 'Draft not found' });
    if (cur.status !== 'open') return res.status(409).json({ error: 'Only an open draft can be changed.' });
    await removeDraftItem(d.id as number, d.itemid as number);
    res.json(await loadDraft(client, d.id as number));
  } catch (err) { fail(res, err); }
});

// Turns the draft into a real order: the only point at which stock is taken and money is owed.
router.post('/drafts/:id/convert', checkSchema({
  id,
  markPaid: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const { orderid } = await convertDraft(d.id as number, { markPaid: d.markPaid === true });
    res.json({ orderid });
  } catch (err) { fail(res, err); }
});

router.post('/drafts/:id/cancel', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const r = await client.query(
      `UPDATE draft_orders SET status = 'cancelled', updatedat = now() WHERE draftid = $1 AND status = 'open' RETURNING draftid`,
      [matchedData(req).id]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This draft is not open.' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.delete('/drafts/:id', checkSchema({ id }), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    // A converted draft is the link to a real order: keep it. Open or cancelled ones can go.
    const r = await client.query(
      `DELETE FROM draft_orders WHERE draftid = $1 AND status IN ('open','cancelled') RETURNING draftid`, [matchedData(req).id]);
    if (!r.rows[0]) return res.status(409).json({ error: 'A converted draft is kept as the record of its order.' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

export default router;
