import express, { Request, Response } from 'express';
import { matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { getConfig } from '../lib/config';
import { toHttp } from '../lib/errors';
import { createCardIntent, fulfillIntent, loadCartItems, placeCodOrder, quote } from '../lib/orders';
import { LIVE_ITEM } from '../lib/sql';
import { getStripe } from '../lib/stripeClient';
import { OrderIDSchema, checkoutSchema } from '../validators/productCheckoutValidator';
import {
  cardOrderSchema, codOrderSchema, productIntentSchema, quoteSchema,
} from '../validators/checkoutValidation';

const router = express.Router();
const invalid = (res: Response) => res.status(400).json({ error: 'Validation error' });

// Cash on delivery, single product.
router.post('/payment-on-delivery/create-order', codOrderSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const { orderid } = await placeCodOrder({
      userid: d.userid, couponCode: d.couponCode, giftCardCode: d.giftCardCode, method: d.giftOnly ? 'gift' : 'cod', currency: d.currency,
      shippingServiceId: d.shippingServiceId ?? null, affiliateCode: d.affiliateCode ?? null,
      items: [{ productid: d.productid, colorid: d.colorid, sizeid: d.sizeid, quantity: d.quantity ?? 1 }],
    });
    res.status(200).json({ orderid });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

// Card: called by the browser after Stripe confirms. We ignore any status the
// browser claims and ask Stripe directly.
router.post('/card/create-order', cardOrderSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const intent = await getStripe().paymentIntents.retrieve(d.paymentid);
    const { orderid } = await fulfillIntent(intent, { expectUserid: d.userid });
    res.status(200).json({ orderid });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

router.get('/orders/status/:orderID', OrderIDSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const { orderID } = matchedData(req);
  try {
    const { rows } = await client.query(
      `SELECT o.orderstatus, p.paymentstatus, p.paymentmethod, o.totalamount, o.subtotal, o.tax_amount, o.coupon_code, p.currency
       FROM orders o JOIN payments p ON p.orderid = o.orderid WHERE o.orderid = $1 AND o.userid = $2`, [orderID, req.userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    const { orderstatus, paymentstatus, paymentmethod } = rows[0];
    const body = { orderstatus, paymentstatus, paymentmethod };
    if (orderstatus === 'Failed' || paymentstatus === 'Failed') return res.status(400).json(body);
    if (paymentmethod === 'Card' && paymentstatus === 'Pending') return res.status(402).json(body);
    // The confirmation page reports the sale to the pixels from this, so the order is
    // only described here — never on the pending/failed bodies above.
    const items = (await client.query(
      `SELECT oi.productid, p.title, oi.quantity, COALESCE(oi.unit_price, p.discount) AS price, oi.colorid, oi.sizeid
       FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND ${LIVE_ITEM}`, [orderID])).rows;
    return res.status(200).json({
      ...body, totalamount: rows[0].totalamount, subtotal: rows[0].subtotal, tax_amount: rows[0].tax_amount,
      coupon_code: rows[0].coupon_code, currency: rows[0].currency ?? undefined, items,
    });
  } catch (error) {
    console.error('Error checking order status:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.get('/checkout/product-details/:productid/:sizeid/:colorid', checkoutSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const { productid, sizeid, colorid } = matchedData(req);
  try {
    const { rows } = await client.query(
      `SELECT p.title, p.price, COALESCE((SELECT v.price FROM product_variants v WHERE v.colorid = $3 AND v.sizeid = $2), p.discount) AS discount, ps.sizename, pc.colorname, pi.imglink, pi.imgalt
       FROM products p
       LEFT JOIN productsizes ps ON ps.productid = p.productid AND ps.sizeid = $2
       LEFT JOIN productcolors pc ON pc.productid = p.productid AND pc.colorid = $3
       JOIN productimages pi ON pi.productid = p.productid AND pi.isprimary = true
       WHERE p.productid = $1 AND p.archived_at IS NULL AND p.online_store`, [productid, sizeid, colorid]);
    if (rows.length === 0) return res.status(404).json({ error: 'Product details not found' });
    res.status(200).json({ ...rows[0], shippingcost: getConfig().shippingFlat });
  } catch (error) {
    console.error('Error fetching product details:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Full price breakdown (coupon, shipping, tax, COD fee) for the checkout screen.
router.post('/checkout/quote', quoteSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const items = d.productid
      ? [{ productid: d.productid, colorid: d.colorid, sizeid: d.sizeid, quantity: d.quantity ?? 1 }]
      : await loadCartItems(client, d.userid);
    const q = await quote(client, { userid: d.userid, items, couponCode: d.couponCode, giftCardCode: d.giftCardCode, method: d.method, shippingServiceId: d.shippingServiceId ?? null });
    res.status(200).json({
      pricing: q.pricing,
      coupon: q.coupon ? { code: q.coupon.code, discount: q.coupon.discount, freeShipping: q.coupon.freeShipping } : null,
      giftCard: q.gift ? { code: q.gift.code, amount: q.gift.amount } : null,
      loyalty: q.loyalty ?? null,
    });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

router.post('/create/payment/create-payment-intent', productIntentSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const { clientSecret, customerSessionClientSecret, pricing, charge } = await createCardIntent({
      userid: d.userID, source: 'product', couponCode: d.couponCode, giftCardCode: d.giftCardCode, currency: d.currency, affiliateCode: d.affiliateCode ?? null,
      shippingServiceId: d.shippingServiceId ?? null,
      items: [{ productid: d.item, colorid: d.colorID, sizeid: d.sizeID, quantity: d.quantity ?? 1 }],
    });
    res.send({ clientSecret, customerSessionClientSecret, pricing, charge });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

export default router;
