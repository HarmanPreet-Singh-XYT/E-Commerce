import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { toHttp } from '../lib/errors';
import { signQuoteToken } from '../lib/auth';
import { accountMail } from '../lib/mailer';
import { siteUrl, storeName } from '../lib/store';

/** Admin handling of price-on-request enquiries. Mounted inside the admin router. */
const router = express.Router();
const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const id = { in: ['params' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

router.get('/quotes', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['requested', 'offer_sent', 'accepted', 'declined', 'closed']] } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const status = matchedData(req).status;
  const args: unknown[] = [];
  const where = status ? (args.push(status), `WHERE q.status = $1`) : '';
  try {
    const rows = (await client.query(
      `SELECT q.quoteid, q.email, q.quantity, q.message, q.status, q.offered_price, q.admin_note, q.accepted_at, q.createdat,
              p.productid, p.title, p.discount AS list_price, u.username
       FROM quotes q JOIN products p ON p.productid = q.productid LEFT JOIN users u ON u.userid = q.userid
       ${where} ORDER BY q.createdat DESC LIMIT 200`, args)).rows
      .map(r => ({ ...r, offered_price: r.offered_price === null ? null : Number(r.offered_price), list_price: Number(r.list_price) }));
    res.json({ quotes: rows });
  } catch (err) { fail(res, err); }
});

router.patch('/quotes/:id', checkSchema({
  id,
  status: { in: ['body'], optional: true, isIn: { options: [['requested', 'offer_sent', 'accepted', 'declined', 'closed']] } },
  offeredPrice: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 99_999_999) }, errorMessage: 'Enter a valid price' },
  note: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 2000 } } },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Check the offer details' });
  const b = req.body ?? {};
  const quoteid = matchedData(req).id as number;
  try {
    const q = (await client.query(
      `SELECT q.*, p.title FROM quotes q JOIN products p ON p.productid = q.productid WHERE q.quoteid = $1`, [quoteid])).rows[0];
    if (!q) return res.status(404).json({ error: 'Quote not found' });
    const offer = b.offeredPrice === undefined ? q.offered_price : b.offeredPrice === null ? null : Number(b.offeredPrice);
    const status = b.status ?? q.status;
    if (['accepted', 'declined', 'closed'].includes(q.status) && status !== q.status) {
      return res.status(409).json({ error: `This quote is already ${q.status}, so its status cannot change.` });
    }
    if (status === 'offer_sent' && (offer === null || offer <= 0)) return res.status(400).json({ error: 'Enter the price you are offering before sending it' });
    const r = await client.query(
      `UPDATE quotes SET status = $2, offered_price = $3, admin_note = CASE WHEN $4 THEN $5 ELSE admin_note END, updatedat = now() WHERE quoteid = $1
       RETURNING quoteid, status, offered_price, admin_note`, [quoteid, status, offer, b.note !== undefined, b.note ?? null]);
    // Only email when an offer is actually sent for the first time (or the price/note changed),
    // so re-saving the same status does not send the customer duplicate emails.
    const offerChanged = q.status !== 'offer_sent' || Number(q.offered_price ?? -1) !== Number(offer ?? -1) || (b.note !== undefined && b.note !== q.admin_note);
    if (status === 'offer_sent' && b.status === 'offer_sent' && offerChanged) {
      // Email the customer a signed accept/decline link.
      const token = signQuoteToken(quoteid);
      const accept = `${siteUrl()}/quote/${quoteid}?token=${encodeURIComponent(token)}&action=accept`;
      const decline = `${siteUrl()}/quote/${quoteid}?token=${encodeURIComponent(token)}&action=decline`;
      await accountMail('quote_offer', q.email, `Your price for ${q.title}`,
        `<p>You asked about <strong>${esc(q.title)}</strong> (${q.quantity} ×).</p>
         <p>We can offer it at <strong>${Number(offer).toFixed(2)}</strong> each.</p>
         ${b.note ? `<p style="color:#555">${esc(b.note)}</p>` : ''}
         <p><a href="${accept}" style="display:inline-block;background:#e8607c;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;margin-right:8px">Accept offer</a>
            <a href="${decline}">Decline</a></p>
         <p style="color:#999;font-size:12px">${esc(storeName())}</p>`);
    }
    res.json({ quote: { ...r.rows[0], offered_price: r.rows[0].offered_price === null ? null : Number(r.rows[0].offered_price) } });
  } catch (err) { fail(res, err); }
});

export default router;
