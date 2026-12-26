import { orderShipments } from '../lib/fulfilment';
import { LIVE_ITEM } from '../lib/sql';
import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { validateCoupon } from '../lib/coupons';
import { toHttp } from '../lib/errors';
import { loadInvoice, renderInvoicePdf } from '../lib/invoice';
import { trackingUrl } from '../lib/carriers';
import { cancelOrder, requestReturn } from '../lib/orders';
import { findGiftCard } from '../lib/giftcards';
import { couponValidateSchema, giftCardValidateSchema } from '../validators/checkoutValidation';

const router = express.Router();

const orderId = { in: ['body' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const };
const cancelSchema = checkSchema({ orderID: orderId });
const returnSchema = checkSchema({
  orderID: orderId,
  reason: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 5, max: 1000 } }, errorMessage: 'Please describe the reason (5-1000 characters)' },
});

const fail = (res: Response, err: unknown) => {
  const { status, body } = toHttp(err);
  res.status(status).json(body);
};

router.post('/user/orders/cancel', cancelSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const userid = req.userId as number;
  try {
    await cancelOrder(d.orderID, { requireUserid: userid });
    res.status(200).json({ message: 'Order cancelled' });
  } catch (err) { fail(res, err); }
});

router.post('/user/returns', returnSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const userid = req.userId as number;
  try {
    res.status(201).json(await requestReturn(userid, d.orderID, d.reason));
  } catch (err) { fail(res, err); }
});

router.post('/user/returns/list', async (req: Request, res: Response) => {
  const userid = req.userId as number;
  try {
    const { rows } = await client.query(
      `SELECT returnid, orderid, reason, status, admin_note, createdat FROM return_requests WHERE userid = $1 ORDER BY createdat DESC`, [userid]);
    res.status(200).json({ data: rows });
  } catch (err) { fail(res, err); }
});

// Order timeline + return state for the customer's own order.
router.post('/user/orders/timeline', checkSchema({ orderID: orderId }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  const userid = req.userId as number;
  try {
    const own = await client.query(`SELECT orderstatus, delivered_at FROM orders WHERE orderid = $1 AND userid = $2`, [d.orderID, userid]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Order not found' });
    const [history, items, ret] = await Promise.all([
      client.query(`SELECT status, note, createdat FROM order_status_history WHERE orderid = $1 AND NOT internal ORDER BY historyid`, [d.orderID]),
      client.query(`SELECT p.productid, p.title, oi.quantity, COALESCE(oi.unit_price, p.discount) AS unit_price
                    FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND ${LIVE_ITEM}`, [d.orderID]),
      client.query(`SELECT returnid, status, reason, admin_note FROM return_requests WHERE orderid = $1 ORDER BY returnid DESC LIMIT 1`, [d.orderID]),
    ]);
    const ship = (await client.query(`SELECT carrier, trackingnumber FROM shipping WHERE orderid = $1 LIMIT 1`, [d.orderID])).rows[0];
    const shipped = !['Confirmed', 'Pending', 'Processing'].includes(own.rows[0].orderstatus);
    res.status(200).json({
      shipments: await orderShipments(d.orderID),
      status: own.rows[0].orderstatus, history: history.rows, items: items.rows, return: ret.rows[0] ?? null,
      shipping: shipped && ship?.trackingnumber ? { carrier: ship.carrier, trackingnumber: ship.trackingnumber, trackingurl: trackingUrl(ship.carrier, ship.trackingnumber) } : null,
    });
  } catch (err) { fail(res, err); }
});

// Owners (and admins) can download an order's invoice as a PDF.
router.get('/user/invoice/:orderID', checkSchema({ orderID: { in: ['params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true } }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const { orderID } = matchedData(req);
  try {
    const inv = await loadInvoice(client, orderID);
    // Same answer for "not yours" and "doesn't exist" so order ids can't be probed.
    if (!inv || (inv.userid !== req.userId && req.userRole !== 'admin')) return res.status(404).json({ error: 'Order not found' });
    const pdf = await renderInvoicePdf(inv);
    res.status(200).set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${inv.invoiceNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    }).send(pdf);
  } catch (err) { fail(res, err); }
});

// Lets the checkout screen preview a coupon before paying.
router.post('/coupon/validate', couponValidateSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    // Seller coupons are judged on that seller's share of the cart, exactly as checkout does.
    const sellerRows = (await client.query(
      `SELECT p.seller_id, SUM(COALESCE((SELECT price FROM product_variants WHERE productid = p.productid AND colorid = c.colorid AND sizeid = c.sizeid), p.discount) * c.quantity) AS subtotal
       FROM cartitems c JOIN products p ON p.productid = c.productid
       WHERE c.userid = $1 AND p.seller_id IS NOT NULL AND p.archived_at IS NULL
       GROUP BY p.seller_id`, [d.userid])).rows;
    const bySeller = new Map<number, number>(sellerRows.map((r: { seller_id: number; subtotal: string | number }) => [Number(r.seller_id), Number(r.subtotal)]));
    const c = await validateCoupon(client, d.userid, d.code, d.subtotal, bySeller);
    res.status(200).json({ code: c.code, discount: c.discount, freeShipping: c.freeShipping });
  } catch (err) { fail(res, err); }
});

// Lets checkout show what a gift card would cover before paying. Same answer for unknown and unusable codes.
router.post('/coupon/gift-card', giftCardValidateSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const d = matchedData(req);
  try {
    const g = await findGiftCard(client, d.code);
    res.status(200).json({ code: g.code, balance: g.balance });
  } catch (err) { fail(res, err); }
});

export default router;
