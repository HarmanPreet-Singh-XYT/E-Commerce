import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { toHttp } from '../lib/errors';
import { editOrderItems, loadEditableOrder, type EditLine } from '../lib/orderEditing';

/** Editing an order's items after it was placed. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const ok = (req: Request) => validationResult(req).isEmpty();

router.get('/orders/:id/edit', checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Validation error' });
  try {
    const data = await loadEditableOrder(matchedData(req).id as number);
    if (!data) return res.status(404).json({ error: 'Order not found' });
    res.json(data);
  } catch (err) { fail(res, err); }
});

/**
 * Replaces the order's lines with the ones given. Prices come from the catalogue, stock
 * moves by the difference only, and the totals are recomputed the same way a checkout
 * computes them.
 */
router.put('/orders/:id/items', checkSchema({
  id: { in: ['params' as const], isInt: { options: { min: 1 } }, toInt: true as const },
  items: { in: ['body'], isArray: { options: { min: 1, max: 100 } } },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 500 } } },
}), async (req: Request, res: Response) => {
  if (!ok(req)) return res.status(400).json({ error: 'Send the full list of items the order should have.' });
  const d = matchedData(req);
  // Validate each line by hand: every field has to be a whole number, and a bad one must
  // be rejected rather than silently coerced into a wrong quantity.
  const items: EditLine[] = [];
  for (const raw of d.items as unknown[]) {
    const it = raw as Record<string, unknown>;
    const productid = Number(it.productid);
    const quantity = Number(it.quantity);
    if (!Number.isInteger(productid) || productid < 1) return res.status(400).json({ error: 'Each item needs a valid product id' });
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return res.status(400).json({ error: 'Each quantity must be a whole number from 1 to 99' });
    const colorid = it.colorid === undefined || it.colorid === null ? null : Number(it.colorid);
    const sizeid = it.sizeid === undefined || it.sizeid === null ? null : Number(it.sizeid);
    if (colorid !== null && (!Number.isInteger(colorid) || colorid < 0)) return res.status(400).json({ error: 'Invalid colour' });
    if (sizeid !== null && (!Number.isInteger(sizeid) || sizeid < 0)) return res.status(400).json({ error: 'Invalid size' });
    items.push({ productid, colorid, sizeid, quantity });
  }
  try {
    const result = await editOrderItems(d.id as number, items, { by: req.adminId ?? undefined, note: d.note as string | undefined });
    res.json({ ...result, order: await loadEditableOrder(d.id as number) });
  } catch (err) { fail(res, err); }
});

export default router;
