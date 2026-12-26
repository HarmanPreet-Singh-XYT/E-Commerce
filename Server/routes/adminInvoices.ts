import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { loadInvoice, renderInvoicePdf } from '../lib/invoice';
import { loadInvoiceSettings, renderPosReceipt, renderSticker } from '../lib/receipts';

/** Invoice dressing and the online / POS / sticker PDF variants. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };

router.get('/invoice-settings', async (_req: Request, res: Response) => {
  try { res.json({ settings: await loadInvoiceSettings(client) }); } catch (err) { fail(res, err); }
});
router.put('/invoice-settings', checkSchema({
  header: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 200) } },
  footer: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 500) } },
  accent: { in: ['body'], optional: true, matches: { options: /^#[0-9a-fA-F]{6}$/ }, errorMessage: 'Use a colour like #e8607c' },
  showTaxId: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Check the invoice settings' });
  const b = req.body ?? {};
  try {
    await client.query(
      `UPDATE invoice_settings SET header = CASE WHEN $1 THEN $2 ELSE header END,
              footer = CASE WHEN $3 THEN $4 ELSE footer END,
              accent = COALESCE($5, accent), show_tax_id = COALESCE($6, show_tax_id), updatedat = now()
       WHERE id`,
      [b.header !== undefined, b.header ? String(b.header).trim() : null,
        b.footer !== undefined, b.footer ? String(b.footer).trim() : null,
        b.accent ?? null, b.showTaxId ?? null]);
    res.json({ settings: await loadInvoiceSettings(client) });
  } catch (err) { fail(res, err); }
});

router.get('/orders/:id/invoice/:variant', checkSchema({
  id: { in: ['params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
  variant: { in: ['params'], isIn: { options: [['online', 'pos', 'sticker']] } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Unknown invoice type' });
  const d = matchedData(req);
  try {
    const inv = await loadInvoice(client, d.id as number);
    if (!inv) return res.status(404).json({ error: 'Order not found' });
    const settings = await loadInvoiceSettings(client);
    const buf = d.variant === 'online' ? await renderInvoicePdf(inv)
      : d.variant === 'pos' ? await renderPosReceipt(inv, settings)
      : await renderSticker(inv, settings);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${d.variant}-${inv.invoiceNumber}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  } catch (err) { fail(res, err); }
});

export default router;
