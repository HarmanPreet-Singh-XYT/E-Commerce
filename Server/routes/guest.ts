import { orderShipments } from '../lib/fulfilment';
import { LIVE_ITEM } from '../lib/sql';
import express, { Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client } from '../data/DB';
import { signTrackToken, verifyTrackToken } from '../lib/auth';
import { startGuest } from '../lib/guest';
import { cancelOrder, requestReturn } from '../lib/orders';
import { toHttp } from '../lib/errors';
import { trackingUrl } from '../lib/carriers';
import { clientIp, keyedLimiter } from '../middleware/rateLimit';
import { PHONE_RE, POSTAL_RE } from '../validators/addressRules';

const router = express.Router();

const str = (min: number, max: number, extra: object = {}) => ({ in: ['body' as const], isString: true as const, trim: true as const, isLength: { options: { min, max } }, ...extra });
export const cartItemRules = (p: string) => ({
  [`${p}.productID`]: { in: ['body' as const], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const },
  [`${p}.colorID`]: { in: ['body' as const], isInt: { options: { min: 0, max: 2_147_483_647 } }, toInt: true as const },
  [`${p}.sizeID`]: { in: ['body' as const], isInt: { options: { min: 0, max: 2_147_483_647 } }, toInt: true as const },
  [`${p}.quantity`]: { in: ['body' as const], isInt: { options: { min: 1, max: 99 } }, toInt: true as const },
});

const guestSchema = checkSchema({
  email: { in: ['body'], isEmail: true, isLength: { options: { max: 128 } }, normalizeEmail: false, trim: true },
  name: str(2, 64),
  phone: { in: ['body'], isString: true, trim: true, matches: { options: PHONE_RE }, errorMessage: 'Enter a valid phone number (7-15 digits, an optional leading +)' },
  'address.line1': str(2, 128),
  'address.line2': { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 128 } } },
  'address.city': str(2, 60),
  'address.state': str(2, 64),
  'address.country': str(2, 56),
  'address.postalcode': { in: ['body'], isString: true, trim: true, matches: { options: POSTAL_RE }, errorMessage: 'Enter a valid postal code' },
  items: { in: ['body'], optional: true, isArray: { options: { max: 50 } } },
  ...cartItemRules('items.*'),
});

// 5 guest sessions per email per hour and a broader per-address ceiling, so changing the email cannot spray accounts.
const guestLimiter = keyedLimiter(5, 60 * 60, req => (typeof req.body?.email === 'string' ? `guest:${req.body.email.trim().toLowerCase()}` : undefined), 'Too many attempts. Please try again later.');
const guestIpLimiter = keyedLimiter(60, 60 * 60, req => `guest-ip:${clientIp(req)}`, 'Too many attempts. Please try again later.');

router.post('/guest/start', guestIpLimiter, guestLimiter, guestSchema, async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return res.status(400).json({ error: 'Please check your details', fields: v.array().map(e => (e as any).path) });
  const d = matchedData(req);
  try {
    const { userid, token, cart } = await startGuest({ email: d.email, name: d.name, phone: d.phone, address: { line1: d.address.line1, line2: d.address.line2, city: d.address.city, state: d.address.state, country: d.address.country, postalcode: d.address.postalcode } }, d.items ?? []);
    res.status(200).json({ userID: userid, token, cart });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * "Find my order" for guests who lost the link: order number plus the email or phone used at checkout.
 * Deliberately vague on failure (same message whether the order exists or the contact is wrong) and rate-limited,
 * so the endpoint cannot be used to enumerate orders. Only guest orders (contact_email set) are eligible.
 */
router.post('/track/lookup',
  keyedLimiter(10, 60 * 60, req => `tracklookup:${clientIp(req)}`, 'Too many lookups. Please try again later.'),
  checkSchema({
    orderNumber: { in: ['body'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true, errorMessage: 'Enter the order number from your confirmation email' },
    contact: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 3, max: 128 } }, errorMessage: 'Enter the email or phone number you used' },
  }),
  async (req: Request, res: Response) => {
    if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Enter your order number and the email or phone you used' });
    const { orderNumber, contact } = matchedData(req);
    const email = String(contact).trim().toLowerCase();
    const digits = String(contact).replace(/\D/g, '');
    try {
      const o = (await client.query(
        `SELECT o.orderid, COALESCE(o.contact_email, u.email) AS email,
                COALESCE((SELECT a.contactnumber FROM shipping sh JOIN addresses a ON a.addressid = sh.addressid
                          WHERE sh.orderid = o.orderid LIMIT 1), u.mobile_number) AS phone
         FROM orders o JOIN users u ON u.userid = o.userid
         WHERE o.orderid = $1 AND o.contact_email IS NOT NULL`, [orderNumber])).rows[0];
      const emailMatches = !!o?.email && String(o.email).toLowerCase() === email;
      const phoneMatches = digits.length >= 7 && String(o?.phone ?? '').replace(/\D/g, '') === digits;
      if (!o || (!emailMatches && !phoneMatches)) {
        // Same answer for "no such order" and "wrong contact": nothing to learn by guessing.
        return res.status(404).json({ error: 'We could not find an order with those details.' });
      }
      res.setHeader('Cache-Control', 'no-store').json({ token: signTrackToken(o.orderid) });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal Server Error' });
    }
  });

// Order status for guests, via the signed link in their email. No personal details beyond what they entered.
router.get('/track/:token', async (req: Request, res: Response) => {
  const orderid = verifyTrackToken(String(req.params.token));
  if (!orderid) return res.status(404).json({ error: 'Order not found' });
  try {
    const o = (await client.query(
      `SELECT o.orderid, o.createdat, o.orderstatus, o.totalamount, o.subtotal, o.discount_amount, o.tax_amount, o.coupon_code,
              p.paymentmethod, p.paymentstatus, p.currency, p.fx_rate, s.shippingcost, s.trackingnumber, s.carrier, s.deliveredat AS estimated_delivery,
              a.city, a.country
       FROM orders o JOIN payments p ON p.orderid = o.orderid
       LEFT JOIN shipping s ON s.orderid = o.orderid LEFT JOIN addresses a ON a.addressid = s.addressid
       WHERE o.orderid = $1 AND o.contact_email IS NOT NULL`, [orderid])).rows[0];
    if (!o) return res.status(404).json({ error: 'Order not found' });
    const items = (await client.query(
      `SELECT p.title, oi.quantity, COALESCE(oi.unit_price, p.discount) AS unit_price
       FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND ${LIVE_ITEM} ORDER BY oi.orderitemid`, [orderid])).rows;
    const history = (await client.query(`SELECT status, createdat FROM order_status_history WHERE orderid = $1 AND NOT internal ORDER BY historyid`, [orderid])).rows;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ shipments: await orderShipments(orderid), order: { ...o, trackingurl: o.orderstatus === 'Confirmed' ? null : trackingUrl(o.carrier, o.trackingnumber) }, items, history });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Guests have no account to sign in to, so the signed link in their email is also what lets them cancel or return.
const guestOrder = async (token: string): Promise<{ orderid: number; userid: number } | null> => {
  const orderid = verifyTrackToken(token);
  if (!orderid) return null;
  const r = (await client.query(`SELECT orderid, userid FROM orders WHERE orderid = $1 AND contact_email IS NOT NULL`, [orderid])).rows[0];
  return r ?? null;
};

router.post('/track/:token/cancel', async (req: Request, res: Response) => {
  try {
    const o = await guestOrder(String(req.params.token));
    if (!o) return res.status(404).json({ error: 'Order not found' });
    await cancelOrder(o.orderid, { requireUserid: o.userid });
    res.status(200).json({ message: 'Order cancelled' });
  } catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

router.post('/track/:token/return', async (req: Request, res: Response) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) return res.status(400).json({ error: 'Please describe the reason (5-1000 characters)' });
  try {
    const o = await guestOrder(String(req.params.token));
    if (!o) return res.status(404).json({ error: 'Order not found' });
    await requestReturn(o.userid, o.orderid, reason);
    res.status(200).json({ message: 'Return requested' });
  } catch (err) { const { status, body } = toHttp(err); res.status(status).json(body); }
});

export default router;
