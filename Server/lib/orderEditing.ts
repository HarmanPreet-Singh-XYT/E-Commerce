import { randomUUID } from 'crypto';
import { PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { reserveStock, restoreStock } from './stock';
import { computePricing, fromCents, toCents } from './pricing';
import { round2 } from './sellers';
import { emit } from './webhooks';
import { notifyOrder } from './mailer';
import { getConfig } from './config';
import { releaseCoupon } from './coupons';
import { refundCardPayment } from './orders';
import { addCredit } from './credits';
import { loyaltySettings } from './loyalty';
import { shippingRuleFor } from './shipping';
import { resolveTaxRates } from './tax';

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
  `SELECT orderitemid, productid, colorid, sizeid, quantity, unit_price, stock_taken FROM orderitems
   WHERE orderid = $1 AND fulfilment_status <> 'Cancelled' ORDER BY orderitemid`, [orderid])).rows;

const lockOrderForEdit = async (conn: PoolClient, orderid: number) => {
  const o = (await conn.query(
    `SELECT o.orderid, o.orderstatus, o.userid, o.totalamount, o.subtotal, o.tax_amount, o.discount_amount,
            o.coupon_code, o.gift_card_id, o.gift_card_amount, o.credit_amount, o.points_used, o.points_discount, o.is_preorder,
            p.paymentmethod, p.paymentstatus, p.paymentgateway_id, p.amount, p.refunded_amount, p.charge_minor, p.refunded_charge_minor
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
 * Re-applies the order's own coupon to the new subtotal using the same rules a checkout uses:
 * percentage, fixed amount or free shipping, seller-scoped coupons, expiry and minimum spend.
 * Returns null when the coupon no longer qualifies (the caller then releases it).
 */
const couponForEdit = async (conn: PoolClient, code: string, subtotal: number, sellerTotals: Map<number, number>) => {
  const c = (await conn.query(`SELECT * FROM coupons WHERE lower(code) = lower($1)`, [code])).rows[0];
  if (!c || !c.active) return null;
  const now = Date.now();
  if (c.validfrom && new Date(c.validfrom).getTime() > now) return null;
  if (c.validuntil && new Date(c.validuntil).getTime() < now) return null;
  let base = subtotal;
  if (c.seller_id) {
    base = sellerTotals.get(c.seller_id) ?? 0;
    if (base <= 0) return null;
  }
  if (c.minpurchaseamount && base < Number(c.minpurchaseamount)) return null;
  const type = (c.discounttype as string) || (c.free_shipping ? 'free_shipping' : 'percentage');
  let discountCents = 0;
  if (type === 'fixed') discountCents = toCents(Number(c.discountamount ?? 0));
  else if (type === 'percentage') discountCents = Math.round((toCents(base) * Number(c.discountpercentage || 0)) / 100);
  if (c.maxdiscountamount) discountCents = Math.min(discountCents, toCents(c.maxdiscountamount));
  discountCents = Math.min(discountCents, toCents(base));
  return {
    couponid: c.couponid as number,
    code: c.code as string,
    discount: fromCents(discountCents),
    freeShipping: type === 'free_shipping' || !!c.free_shipping,
    sellerId: c.seller_id ? Number(c.seller_id) : undefined,
  };
};

interface PricedLine extends EditLine {
  unit_price: number;
  tax_class: 'standard' | 'reduced' | 'zero' | 'exempt';
  seller_id: number | null;
  seller_account_id: number | null;
  commission_percent: number | null;
  plan_commission: number | null;
  cost_price: number | null;
  s_rate: number | null;
  s_free: number | null;
}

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
    if (o.is_preorder) throw new CheckoutError('INVALID_STATE', 'A pre-order cannot be edited. Cancel it and place it again.');
    const before = await currentLines(conn, orderid);

    // Take the product price and seller/tax facts from the catalogue, exactly as a checkout would.
    const priced: PricedLine[] = [];
    for (const l of newLines) {
      if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99) throw new CheckoutError('INVALID', 'Quantity must be between 1 and 99');
      const p = (await conn.query(
        `SELECT p.title, p.archived_at, p.discount, p.tax_class, p.seller_id, p.cost_price,
                sl.shipping_rate AS s_rate, sl.free_shipping_over AS s_free,
                CASE WHEN sl.userid IS NOT NULL THEN sl.seller_id END AS seller_account_id,
                sl.commission_percent, vp.commission_percent AS plan_commission,
                COALESCE((SELECT price FROM product_variants WHERE productid = p.productid AND colorid = $2 AND sizeid = $3), p.discount) AS unit_price
         FROM products p
         LEFT JOIN sellers sl ON sl.seller_id = p.seller_id
         LEFT JOIN seller_subscriptions ss ON ss.seller_id = sl.seller_id AND ss.status IN ('trial','active','past_due') AND sl.userid IS NOT NULL
         LEFT JOIN vendor_plans vp ON vp.planid = ss.planid AND vp.active
         WHERE p.productid = $1`, [l.productid, l.colorid ?? 0, l.sizeid ?? 0])).rows[0];
      if (!p || p.archived_at) throw new CheckoutError('PRODUCT_NOT_FOUND', 'That product is no longer available');
      priced.push({
        ...l, unit_price: Number(p.unit_price),
        tax_class: (p.tax_class as PricedLine['tax_class']) ?? 'standard',
        seller_id: p.seller_id === null || p.seller_id === undefined ? null : Number(p.seller_id),
        seller_account_id: p.seller_account_id === null || p.seller_account_id === undefined ? null : Number(p.seller_account_id),
        commission_percent: p.commission_percent === null || p.commission_percent === undefined ? null : Number(p.commission_percent),
        plan_commission: p.plan_commission === null || p.plan_commission === undefined ? null : Number(p.plan_commission),
        cost_price: p.cost_price === null || p.cost_price === undefined ? null : Number(p.cost_price),
        s_rate: p.s_rate === null || p.s_rate === undefined ? null : Number(p.s_rate),
        s_free: p.s_free === null || p.s_free === undefined ? null : Number(p.s_free),
      });
    }

    // Rebuild stock: restore what the live lines actually took, then reserve the new order exactly.
    if (before.length) {
      await restoreStock(conn, before.map(l => ({
        productid: l.productid, quantity: l.quantity, sizeid: l.sizeid, colorid: l.colorid,
        stock_taken: typeof l.stock_taken === 'string' ? JSON.parse(l.stock_taken) : l.stock_taken,
      })));
    }
    const stockTaken = await reserveStock(conn, priced.map(l => ({ productid: l.productid, quantity: l.quantity, sizeid: l.sizeid, colorid: l.colorid })));

    // Read the links before the rows go: the order-detail and invoice queries join through
    // orderitems.shippingid/paymentid, so a rebuilt line must carry the same ones.
    const links = (await conn.query(
      `SELECT shippingid, paymentid FROM orderitems WHERE orderid = $1 LIMIT 1`, [orderid])).rows[0] ?? {};
    await conn.query(`DELETE FROM orderitems WHERE orderid = $1`, [orderid]);
    // Consignments cascade with their items; rebuild them per seller below.
    await conn.query(`DELETE FROM consignments WHERE orderid = $1`, [orderid]);

    const subtotalCents = priced.reduce((s, l) => s + toCents(l.unit_price) * l.quantity, 0);
    const subtotal = subtotalCents / 100;
    const sellerTotals = new Map<number, number>();
    for (const l of priced) if (l.seller_id) sellerTotals.set(l.seller_id, (sellerTotals.get(l.seller_id) ?? 0) + (toCents(l.unit_price) * l.quantity) / 100);

    // The coupon is re-applied to the new subtotal; a coupon that no longer qualifies is dropped and released.
    let couponCode: string | null = o.coupon_code ?? null;
    const applied = o.coupon_code ? await couponForEdit(conn, o.coupon_code, subtotal, sellerTotals) : null;
    if (o.coupon_code && !applied) {
      couponCode = null;
      await releaseCoupon(conn, o.userid, o.coupon_code);
    }
    const discount = applied?.discount ?? 0;
    const sellerBase = applied?.sellerId ? (sellerTotals.get(applied.sellerId) ?? 0) : 1;

    const consignmentItems = new Map<number | null, number[]>();
    for (let i = 0; i < priced.length; i++) {
      const l = priced[i];
      const sellerId = l.seller_account_id;
      const pct = sellerId ? Number(l.commission_percent ?? l.plan_commission ?? getConfig().commissionPercent) : null;
      // A seller's own coupon comes off what they earn, matching checkout.
      const kept = applied?.sellerId && sellerId === applied.sellerId && sellerBase > 0 ? 1 - discount / sellerBase : 1;
      const earning = sellerId ? round2(l.unit_price * l.quantity * kept * (1 - (pct as number) / 100)) : 0;
      const inserted = await conn.query(
        `INSERT INTO orderitems (orderid, productid, quantity, unit_price, colorid, sizeid, fulfilment_status,
                                 shippingid, paymentid, seller_id, commission_percent, seller_earning, cost_price, stock_taken)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING orderitemid`,
        [orderid, l.productid, l.quantity, l.unit_price, l.colorid ?? 0, l.sizeid ?? 0,
          links.shippingid ?? null, links.paymentid ?? null, sellerId, pct, earning, l.cost_price, JSON.stringify(stockTaken[i] ?? { product: 0 })]);
      consignmentItems.set(sellerId, [...(consignmentItems.get(sellerId) ?? []), inserted.rows[0].orderitemid]);
    }
    for (const [sellerID, ids] of consignmentItems) {
      const c = await conn.query(`INSERT INTO consignments (orderid, seller_id, status) VALUES ($1,$2,'pending') RETURNING consignmentid`, [orderid, sellerID]);
      await conn.query(`INSERT INTO consignment_items (consignmentid, orderitemid) SELECT $1, UNNEST($2::int[])`, [c.rows[0].consignmentid, ids]);
    }

    // Destination, tax and shipping are re-resolved exactly like a checkout.
    const addr = (await conn.query(
      `SELECT a.country, a.state FROM shipping s JOIN addresses a ON a.addressid = s.addressid WHERE s.orderid = $1 LIMIT 1`, [orderid])).rows[0];
    const exempt = (await conn.query(`SELECT tax_exempt FROM users WHERE userid = $1`, [o.userid])).rows[0]?.tax_exempt === true;
    const taxRates = await resolveTaxRates(conn, { country: addr?.country ?? null, region: addr?.state ?? null, exempt });
    const taxLines = (() => {
      const by = new Map<string, number>();
      for (const l of priced) by.set(l.tax_class, (by.get(l.tax_class) ?? 0) + toCents(l.unit_price) * l.quantity / 100);
      return [...by].map(([taxClass, s]) => ({ taxClass: taxClass as PricedLine['tax_class'], subtotal: s }));
    })();

    const shipRow = (await conn.query(`SELECT shippingmethod FROM shipping WHERE orderid = $1 LIMIT 1`, [orderid])).rows[0];
    let shippingRule = await shippingRuleFor(conn, o.userid);
    if (shipRow?.shippingmethod) {
      const svc = (await conn.query(
        `SELECT rate, free_over FROM shipping_services WHERE active AND lower(country) = lower($1) AND name = $2 LIMIT 1`,
        [addr?.country ?? '', shipRow.shippingmethod])).rows[0];
      if (svc) {
        const storeFree = getConfig().freeShippingThreshold;
        const freeOver = svc.free_over === null ? (Number.isFinite(storeFree) ? storeFree : Infinity) : Number(svc.free_over);
        shippingRule = { rate: Number(svc.rate), freeOver };
      }
    }
    // Sellers with their own shipping rate ship separately, same as quote().
    const own = new Map<number, { subtotal: number; override: { rate: number; freeOver: number } }>();
    let rest = 0;
    for (const l of priced) {
      const cost = toCents(l.unit_price) * l.quantity / 100;
      if (l.seller_id && l.s_rate !== null && l.s_rate !== undefined) {
        const g = own.get(l.seller_id) ?? { subtotal: 0, override: { rate: l.s_rate, freeOver: l.s_free ?? Infinity } };
        g.subtotal += cost; own.set(l.seller_id, g);
      } else rest += cost;
    }
    const parcels = own.size ? [...(rest > 0 ? [{ subtotal: rest }] : []), ...own.values()] : undefined;

    const pricing = computePricing({
      subtotal, discount, freeShipping: applied?.freeShipping, taxLines, parcels, shippingRule,
      cod: o.paymentmethod === 'Payment on Delivery',
      giftBalance: Number(o.gift_card_amount) || 0,
      creditBalance: Number(o.credit_amount) || 0,
      creditMaxPercent: getConfig().storeCreditMaxPercent,
      pointsDiscount: Number(o.points_discount) || 0,
      taxRates,
    });

    // Balance the customer's stored value if the new total no longer needs as much.
    const oldGift = round2(Number(o.gift_card_amount) || 0);
    const newGift = round2(pricing.giftCard);
    if (newGift < oldGift && o.gift_card_id) {
      await conn.query(`UPDATE giftcards SET balance = balance + $2 WHERE cardid = $1`, [o.gift_card_id, round2(oldGift - newGift)]);
    }
    const oldCredit = round2(Number(o.credit_amount) || 0);
    const newCredit = round2(pricing.storeCredit);
    if (newCredit < oldCredit) {
      await addCredit(conn, o.userid, round2(oldCredit - newCredit), 'order_edit_refund', `order-credit-edit:${orderid}:${randomUUID()}`);
    }
    const oldPointsDiscount = round2(Number(o.points_discount) || 0);
    const newPointsDiscount = round2(pricing.pointsDiscount);
    let newPointsUsed = Number(o.points_used) || 0;
    if (newPointsDiscount < oldPointsDiscount && newPointsUsed > 0) {
      const s = await loyaltySettings(conn);
      const backPoints = s.point_value > 0 ? Math.min(newPointsUsed, Math.round((oldPointsDiscount - newPointsDiscount) / s.point_value)) : 0;
      if (backPoints > 0) {
        await conn.query(
          `INSERT INTO loyalty_ledger (userid, points, reason, reference) VALUES ($1,$2,'order_edit_refund',$3)
           ON CONFLICT (userid, reference) DO NOTHING`, [o.userid, backPoints, `order-points-edit:${orderid}:${randomUUID()}`]);
        newPointsUsed -= backPoints;
      }
    }

    // Payment reconciliation: an unpaid order simply follows the new amount due; a captured card
    // payment is partly refunded if the total dropped, and a higher total has to be a new order.
    if (o.paymentmethod === 'Payment on Delivery' || (o.paymentstatus === 'Pending' && o.paymentmethod !== 'Card')) {
      await conn.query(`UPDATE payments SET amount = $2 WHERE orderid = $1`, [orderid, pricing.due]);
    } else if (o.paymentmethod === 'Card') {
      const paidAvailable = Math.max(0, toCents(o.amount) - toCents(o.refunded_amount));
      if (toCents(pricing.due) > paidAvailable) {
        throw new CheckoutError('INVALID_STATE', 'The new total is higher than what has already been paid. Create a new order for the extra items instead.');
      }
      const diff = paidAvailable - toCents(pricing.due);
      if (diff > 0) {
        await refundCardPayment(conn, {
          orderid, paymentgateway_id: o.paymentgateway_id, paid_amount: o.amount, refunded_amount: o.refunded_amount,
          charge_minor: o.charge_minor, refunded_charge_minor: o.refunded_charge_minor,
        }, diff);
        await conn.query(
          `UPDATE payments SET refunded_amount = refunded_amount + $2,
                  paymentstatus = CASE WHEN amount <= refunded_amount + $2 THEN 'Refunded' ELSE 'Partially Refunded' END
           WHERE orderid = $1`, [orderid, round2(diff / 100)]);
      }
    } else if (o.paymentmethod === 'Gift Card') {
      // The full order was paid from the gift card; a higher total needs a fresh payment.
      if (toCents(pricing.due) > 0) {
        throw new CheckoutError('INVALID_STATE', 'The new total is more than the gift card covered. Create a new order for the extra items instead.');
      }
    }

    await conn.query(
      `UPDATE orders SET totalamount = $2, subtotal = $3, tax_amount = $4, discount_amount = $5, coupon_code = $6,
              gift_card_amount = $7, credit_amount = $8, points_used = $9, points_discount = $10,
              tax_breakdown = $11::jsonb, updatedat = CURRENT_TIMESTAMP WHERE orderid = $1`,
      [orderid, pricing.total, pricing.subtotal, pricing.tax, pricing.discount, couponCode,
        pricing.giftCard, pricing.storeCredit, newPointsUsed, pricing.pointsDiscount,
        pricing.taxBreakdown.length ? JSON.stringify(pricing.taxBreakdown) : null]);
    await conn.query(`UPDATE shipping SET shippingcost = $2 WHERE orderid = $1`, [orderid, pricing.shipping]);
    await conn.query(
      `INSERT INTO order_status_history (orderid, status, note) VALUES ($1, $2, $3)`,
      [orderid, o.orderstatus, `Order edited${opts.note ? `: ${opts.note}` : ''} (was ${Number(o.totalamount).toFixed(2)}, now ${pricing.total.toFixed(2)})`]);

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
