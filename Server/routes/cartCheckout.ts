import express, { Request, Response } from 'express';
import { matchedData, validationResult } from 'express-validator';
import { client } from '../data/DB';
import { getConfig } from '../lib/config';
import { toHttp } from '../lib/errors';
import { createCardIntent, fulfillIntent, loadCartItems, placeCodOrder } from '../lib/orders';
import { getStripe } from '../lib/stripeClient';
import { cartCardOrderSchema, cartUserParamSchema, cartUserSchema } from '../validators/checkoutValidation';

const router = express.Router();
const invalid = (res: Response) => res.status(400).json({ error: 'Validation error' });

router.get('/checkout-cart/product-details/:userID', cartUserParamSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const { userID } = matchedData(req);
  try {
    const { rows } = await client.query(
      `SELECT p.title, p.price, COALESCE((SELECT v.price FROM product_variants v WHERE v.colorid = c.colorid AND v.sizeid = c.sizeid), p.discount) AS discount, ps.sizename, pc.colorname, pi.imglink, pi.imgalt, c.quantity
       FROM cartitems c
       JOIN products p ON p.productid = c.productid
       LEFT JOIN productsizes ps ON ps.productid = p.productid AND ps.sizeid = c.sizeid
       LEFT JOIN productcolors pc ON pc.productid = p.productid AND pc.colorid = c.colorid
       JOIN productimages pi ON pi.productid = p.productid AND pi.isprimary = true
       WHERE c.userid = $1 ORDER BY c.cartitemid`, [userID]);
    if (rows.length === 0) return res.status(404).json({ error: 'cart items not found' });
    res.status(200).json({ products: rows.map(r => ({ ...r, shippingcost: getConfig().shippingFlat })) });
  } catch (error) {
    console.error('Error fetching product details:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// One order for the whole cart; the cart is emptied in the same transaction.
router.post('/cart-payment-on-delivery/create-order', cartUserSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const items = await loadCartItems(client, d.userID);
    const { orderid } = await placeCodOrder({ userid: d.userID, items, couponCode: d.couponCode, giftCardCode: d.giftCardCode, method: d.giftOnly ? 'gift' : 'cod', clearCart: true, currency: d.currency, shippingServiceId: d.shippingServiceId ?? null, affiliateCode: d.affiliateCode ?? null });
    res.status(200).json({ message: 'Successfully created orders', orderid });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

router.post('/cart-card/create-order', cartCardOrderSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const intent = await getStripe().paymentIntents.retrieve(d.paymentid);
    const { orderid } = await fulfillIntent(intent, { expectUserid: d.userID });
    res.status(200).json({ message: 'Successfully created orders', orderid });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

router.post('/create/cart-payment/create-payment-intent', cartUserSchema, async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return invalid(res);
  const d = matchedData(req);
  try {
    const items = await loadCartItems(client, d.userID);
    const { clientSecret, customerSessionClientSecret, pricing, charge } = await createCardIntent({ userid: d.userID, source: 'cart', items, couponCode: d.couponCode, giftCardCode: d.giftCardCode, currency: d.currency, shippingServiceId: d.shippingServiceId ?? null, affiliateCode: d.affiliateCode ?? null });
    res.send({ clientSecret, customerSessionClientSecret, pricing, charge });
  } catch (err) {
    const { status, body } = toHttp(err);
    res.status(status).json(body);
  }
});

export default router;
