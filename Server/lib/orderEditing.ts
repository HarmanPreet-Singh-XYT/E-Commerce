import { PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { reserveStock, restoreStock } from './stock';
import { toCents } from './pricing';
import { round2 } from './sellers';
import { emit } from './webhooks';
import { notifyOrder } from './mailer';

/**
 * Editing an order after it was placed.
 *
 * Before this the only post-placement change was a cancellation, so fixing a wrong size or
 * adding an item meant cancelling and rebuilding — which distorts settlements, loyalty and
 * the customer's order history. An edit now adjusts only what changed: the stock delta is
 * what is taken or returned, never the whole order.
 *
 * Only an order that has not started shipping can be edited. Once a line is on its way,
 * the honest answer is a return or a second order, not a rewrite of history.
 */

export interface EditLine { productid: number; colorid?: number | null; sizeid?: number | null; quantity: number }

const EDITABLE = ['Pending', 'Confirmed', 'Processing'];

/** The lines an order currently has, excluding any that were cancelled. */
const currentLines = async (conn: PoolClient, orderid: number) => (await conn.query(
  `SELECT orderitemid, productid, colorid, sizeid, quantity, unit_price FROM orderitems
   WHERE orderid = $1 AND fulfilment_status <> 'Cancelled' ORDER BY orderitemid`, [orderid])).rows;

const lockOrderForEdit = async (conn: PoolClient, orderid: number) => {
  const o = (await conn.query(
    `SELECT o.orderid, o.orderstatus, o.userid, o.totalamount, o.subtotal, o.tax_amount, o.discount_amount,
            o.coupon_code, o.gift_card_amount, o.credit_amount, o.points_used, o.points_discount,
            p.paymentmethod, p.paymentstatus, p.refunded_amount
     FROM orders o LEFT JOIN payments p ON p.orderid = o.orderid
     WHERE o.orderid = $1 FOR UPDATE OF o`, [orderid])).rows[0];
  if (!o) throw new CheckoutError('NOT_FOUND', 'Order not found');
  if (!EDITABLE.includes(o.orderstatus)) {
    throw new CheckoutError('INVALID_STATE', `An order that is ${o.orderstatus} cannot be edited.`);
  }
  const shipped = (await conn.query(
    `SELECT 1 FROM orderitems WHERE orderid = $1 AND fulfilment_status IN ('Shipped','Delivered') LIMIT 1`, [orderid])).rowCount;
  if (shipped) throw new CheckoutError('INVALID_STATE', 'Part of this order has already shipped, so it cannot be edited. Use a return or a new order instead.');
  return o;
};

/**
 * Works out what to take from stock and what to put back, by comparing the order as it
 * was with the lines it should now have. Only the difference moves.
 */
const stockDelta = (before: { productid: number; colorid: number | null; sizeid: number | null; quantity: number }[], after: EditLine[]) => {
  // A product with no options has NO row in orderitems (null), but the edit is expressed as
  // 0. Normalising both sides is what lets the two be compared at all: without it every
  // line looks brand new and no stock ever moves.
  const key = (l: { productid: number; colorid?: number | null; sizeid?: number | null }) =>
    `${l.productid}:${l.colorid || 0}:${l.sizeid || 0}`;
  const was = new Map<string, number>();
  for (const l of before) was.set(key(l), (was.get(key(l)) ?? 0) + l.quantity);
  const will = new Map<string, number>();
  for (const l of after) will.set(key(l), (will.get(key(l)) ?? 0) + l.quantity);

  const take: EditLine[] = [], give: EditLine[] = [];
  for (const k of new Set([...was.keys(), ...will.keys()])) {
    const [productid, colorid, sizeid] = k.split(':').map(Number);
    const diff = (will.get(k) ?? 0) - (was.get(k) ?? 0);
    if (diff > 0) take.push({ productid, colorid, sizeid, quantity: diff });
    else if (diff < 0) give.push({ productid, colorid, sizeid, quantity: -diff });
  }
  return { take, give };
};

/**
 * Replaces the order's lines. New lines are priced from the catalogue (never from the
 * caller), the whole order is re-quoted through the same pricing path a checkout uses,
 * and the stored totals are rewritten to match.
 */
export const editOrderItems = async (
  orderid: number,
  newLines: EditLine[],
  opts: { by?: number; note?: string } = {},
): Promise<{ total: number; previousTotal: number }> => {
  if (newLines.length === 0) throw new CheckoutError('INVALID', 'An order needs at least one item. Cancel it instead.');

  const result = await withTransaction(async conn => {
    const o = await lockOrderForEdit(conn, orderid);
    const before = await currentLines(conn, orderid);

    // Take the product price from the catalogue, exactly as a checkout would.
    const priced: (EditLine & { unit_price: number })[] = [];
    for (const l of newLines) {
      if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99) throw new CheckoutError('INVALID', 'Quantity must be between 1 and 99');
      const p = (await conn.query(
        `SELECT p.title, p.archived_at, COALESCE((SELECT price FROM product_variants WHERE productid = p.productid AND colorid = $2 AND sizeid = $3), p.discount) AS unit_price
         FROM products p WHERE p.productid = $1`, [l.productid, l.colorid ?? 0, l.sizeid ?? 0])).rows[0];
      if (!p || p.archived_at) throw new CheckoutError('PRODUCT_NOT_FOUND', 'That product is no longer available');
      priced.push({ ...l, unit_price: Number(p.unit_price) });
    }

    const { take, give } = stockDelta(before, newLines);
    // Return first, so an edit that swaps one size for another cannot fail on a count it is about to free up.
    if (give.length) await restoreStock(conn, give);
    if (take.length) await reserveStock(conn, take);

    // Read the links before the rows go: the order-detail and invoice queries join through
    // orderitems.shippingid/paymentid, so a rebuilt line must carry the same ones.
    const links = (await conn.query(
      `SELECT shippingid, paymentid FROM orderitems WHERE orderid = $1 LIMIT 1`, [orderid])).rows[0] ?? {};
    await conn.query(`DELETE FROM orderitems WHERE orderid = $1`, [orderid]);
    for (const l of priced) {
      // A line keeps its seller and commission, so payouts still follow the goods.
      const meta = (await conn.query(
        `SELECT p.seller_id, s.commission_percent, vp.commission_percent AS plan_commission
         FROM products p
         LEFT JOIN sellers s ON s.seller_id = p.seller_id AND s.userid IS NOT NULL
         LEFT JOIN seller_subscriptions ss ON ss.seller_id = s.seller_id AND ss.status IN ('trial','active','past_due')
         LEFT JOIN vendor_plans vp ON vp.planid = ss.planid AND vp.active
         WHERE p.productid = $1`, [l.productid])).rows[0];
      const pct = meta?.seller_id ? Number(meta.commission_percent ?? meta.plan_commission ?? 0) : null;
      const earning = meta?.seller_id ? round2(l.unit_price * l.quantity * (1 - (pct as number) / 100)) : 0;
      await conn.query(
        `INSERT INTO orderitems (orderid, productid, quantity, unit_price, colorid, sizeid, fulfilment_status,
                                 shippingid, paymentid, seller_id, commission_percent, seller_earning)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9,$10,$11)`,
        [orderid, l.productid, l.quantity, l.unit_price, l.colorid ?? 0, l.sizeid ?? 0,
          links.shippingid ?? null, links.paymentid ?? null, meta?.seller_id ?? null, pct, earning]);
    }

    // Re-price the order the same way checkout does, so tax and shipping stay correct.
    const subtotalCents = priced.reduce((s, l) => s + toCents(l.unit_price) * l.quantity, 0);
    const subtotal = subtotalCents / 100;
    const { computePricing } = await import('./pricing');
    const { resolveTaxRates } = await import('./tax');
    const addr = (await conn.query(
      `SELECT a.country, a.state FROM shipping s JOIN addresses a ON a.addressid = s.addressid WHERE s.orderid = $1 LIMIT 1`, [orderid])).rows[0];
    const exempt = (await conn.query(`SELECT tax_exempt FROM users WHERE userid = $1`, [o.userid])).rows[0]?.tax_exempt === true;
    const taxRates = await resolveTaxRates(conn, { country: addr?.country, region: addr?.state, exempt });

    // The coupon is re-applied to the new subtotal; a coupon that no longer qualifies is dropped.
    let discount = 0, couponCode: string | null = o.coupon_code ?? null;
    if (o.coupon_code) {
      const c = (await conn.query(
        `SELECT discountpercentage, maxdiscountamount, minpurchaseamount FROM coupons WHERE lower(code) = lower($1) AND active`, [o.coupon_code])).rows[0];
      if (c && (c.minpurchaseamount === null || subtotal >= Number(c.minpurchaseamount))) {
        discount = subtotal * Number(c.discountpercentage) / 100;
        if (c.maxdiscountamount !== null) discount = Math.min(discount, Number(c.maxdiscountamount));
        discount = round2(discount);
      } else {
        couponCode = null;
      }
    }

    // Existing credit, points and gift card stay applied; only the goods changed.
    const pricing = computePricing({
      subtotal, discount,
      taxLines: await (async () => {
        const by = new Map<string, number>();
        for (const l of priced) {
          const cls = (await conn.query(`SELECT tax_class FROM products WHERE productid = $1`, [l.productid])).rows[0]?.tax_class ?? 'standard';
          by.set(cls, (by.get(cls) ?? 0) + toCents(l.unit_price) * l.quantity / 100);
        }
        return [...by].map(([taxClass, s]) => ({ taxClass: taxClass as 'standard' | 'reduced' | 'zero' | 'exempt', subtotal: s }));
      })(),
      cod: o.paymentmethod === 'Payment on Delivery',
      giftBalance: Number(o.gift_card_amount) || 0,
      creditBalance: Number(o.credit_amount) || 0,
      pointsDiscount: Number(o.points_discount) || 0,
      taxRates,
    });

    await conn.query(
      `UPDATE orders SET totalamount = $2, subtotal = $3, tax_amount = $4, discount_amount = $5, coupon_code = $6,
              updatedat = CURRENT_TIMESTAMP WHERE orderid = $1`,
      [orderid, pricing.total, pricing.subtotal, pricing.tax, pricing.discount, couponCode]);
    // The payment amount follows the order; a shortfall is now owed on delivery or by invoice.
    await conn.query(`UPDATE payments SET amount = $2 WHERE orderid = $1`, [orderid, pricing.due]);
    await conn.query(
      `INSERT INTO order_status_history (orderid, status, note) VALUES ($1, $2, $3)`,
      [orderid, o.orderstatus, `Order edited${opts.note ? `: ${opts.note}` : ''} (was ${Number(o.totalamount).toFixed(2)}, now ${pricing.total.toFixed(2)})`]);

    // A seller's parcel rows are rebuilt from the items on the next fulfilment read, so
    // there is nothing to patch here.

    return { total: pricing.total, previousTotal: Number(o.totalamount) };
  });

  // The customer is told their order changed, not sent a fresh confirmation.
  notifyOrder('order_updated', orderid, { previousTotal: result.previousTotal.toFixed(2), total: result.total.toFixed(2) });
  emit('order.edited', { orderid, total: result.total, previousTotal: result.previousTotal });
  return result;
};

/** Reads an order ready for the edit screen: its lines plus what can still be changed. */
export const loadEditableOrder = async (orderid: number) => {
  const o = (await client.query(
    `SELECT o.orderid, o.orderstatus, o.totalamount, o.subtotal, o.tax_amount, o.discount_amount, o.coupon_code,
            u.username, u.email, p.paymentmethod, p.paymentstatus
     FROM orders o JOIN users u ON u.userid = o.userid LEFT JOIN payments p ON p.orderid = o.orderid
     WHERE o.orderid = $1`, [orderid])).rows[0];
  if (!o) return null;
  const items = await currentLines(client as unknown as PoolClient, orderid);
  const shipped = (await client.query(
    `SELECT COUNT(*)::int AS n FROM orderitems WHERE orderid = $1 AND fulfilment_status IN ('Shipped','Delivered')`, [orderid])).rows[0].n as number;
  return {
    order: o, items,
    editable: EDITABLE.includes(o.orderstatus) && shipped === 0,
    reason: !EDITABLE.includes(o.orderstatus)
      ? `An order that is ${o.orderstatus} cannot be edited.`
      : shipped > 0 ? 'Part of this order has already shipped.' : undefined,
  };
};
