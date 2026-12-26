import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { advanceOrder, cancelOrder, refundCardPayment } from './orders';
import { getStripe } from './stripeClient';
import { toCents } from './pricing';
import { round2 } from './sellers';
import { notifyOrder } from './mailer';
import { trackingUrl } from './carriers';
import { restoreStock } from './stock';
import { emit } from './webhooks';

/**
 * Sellers ship their own items. The customer-facing order moves on by itself:
 * Processing once some items are out, Shipped once all are, Delivered once all have arrived.
 */
const settleOrder = async (orderid: number, tracking: { trackingnumber?: string; carrier?: string } = {}): Promise<void> => {
  const o = (await client.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o) return;
  const c = (await client.query(
    `SELECT COUNT(*) FILTER (WHERE fulfilment_status <> 'Cancelled')::int AS live,
            COUNT(*) FILTER (WHERE fulfilment_status IN ('Shipped','Delivered'))::int AS out,
            COUNT(*) FILTER (WHERE fulfilment_status = 'Delivered')::int AS done
     FROM orderitems WHERE orderid = $1`, [orderid])).rows[0];
  if (!c.live) return;
  if (c.done === c.live && ['Confirmed', 'Processing', 'Shipped'].includes(o.orderstatus)) {
    if (o.orderstatus !== 'Shipped') await advanceOrder(orderid, 'Shipped', tracking);
    await advanceOrder(orderid, 'Delivered');
    emit('order.fulfilled', { orderid, status: 'Shipped', tracking });
    emit('order.fulfilled', { orderid, status: 'Delivered' });
  } else if (c.out === c.live && ['Confirmed', 'Processing'].includes(o.orderstatus)) {
    await advanceOrder(orderid, 'Shipped', tracking);
    emit('order.fulfilled', { orderid, status: 'Shipped', tracking });
  } else if (c.out > 0 && o.orderstatus === 'Confirmed') {
    await advanceOrder(orderid, 'Processing');
  }
};

const lockSellerItems = async (conn: import('pg').PoolClient, sellerId: number, orderid: number) => {
  const o = (await conn.query(
    `SELECT o.orderstatus, p.paymentmethod, p.paymentstatus FROM orders o JOIN payments p ON p.orderid = o.orderid WHERE o.orderid = $1 FOR UPDATE OF o`, [orderid])).rows[0];
  const own = await conn.query(`SELECT orderitemid, fulfilment_status FROM orderitems WHERE orderid = $1 AND seller_id = $2 FOR UPDATE`, [orderid, sellerId]);
  if (!o || own.rowCount === 0) throw new CheckoutError('NOT_FOUND', 'Order not found');
  return { o, items: own.rows as { orderitemid: number; fulfilment_status: string }[] };
};

export const shipSellerItems = async (sellerId: number, orderid: number, t: { trackingnumber: string; carrier?: string }): Promise<void> => {
  await withTransaction(async conn => {
    const { o, items } = await lockSellerItems(conn, sellerId, orderid);
    if (!['Confirmed', 'Processing'].includes(o.orderstatus)) throw new CheckoutError('INVALID_STATE', `This order is ${o.orderstatus}, so it cannot be shipped.`);
    // A held order is one the risk check flagged: nothing leaves the building until an
    // admin has looked at it.
    const held = (await conn.query(`SELECT 1 FROM orders WHERE orderid = $1 AND held_at IS NOT NULL`, [orderid])).rowCount;
    if (held) throw new CheckoutError('INVALID_STATE', 'This order is on hold for review and cannot be shipped yet.');
    // Card orders are only shipped once the money has actually arrived. A partial seller refund
    // (one line cancelled) still counts as cleared for the remaining lines.
    if (o.paymentmethod === 'Card' && o.paymentstatus !== 'Confirmed' && o.paymentstatus !== 'Partially Refunded') throw new CheckoutError('INVALID_STATE', 'The payment for this order has not cleared yet.');
    const todo = items.filter(i => i.fulfilment_status === 'Pending');
    if (!todo.length) throw new CheckoutError('INVALID_STATE', 'Your items in this order are already shipped.');
    await conn.query(
      `UPDATE orderitems SET fulfilment_status = 'Shipped', tracking_number = $3, carrier = $4, shipped_at = now()
       WHERE orderid = $1 AND seller_id = $2 AND fulfilment_status = 'Pending'`, [orderid, sellerId, t.trackingnumber, t.carrier ?? null]);
    await conn.query(`INSERT INTO order_status_history (orderid, status, note) VALUES ($1, $2, $3)`, [orderid, o.orderstatus, `Seller shipped their items (tracking ${t.trackingnumber})`]);
  });
  await settleOrder(orderid, t);
};

export const deliverSellerItems = async (sellerId: number, orderid: number): Promise<void> => {
  await withTransaction(async conn => {
    const { o, items } = await lockSellerItems(conn, sellerId, orderid);
    if (!['Processing', 'Shipped'].includes(o.orderstatus)) throw new CheckoutError('INVALID_STATE', `This order is ${o.orderstatus}.`);
    if (!items.some(i => i.fulfilment_status === 'Shipped')) throw new CheckoutError('INVALID_STATE', 'Ship your items before marking them delivered.');
    await conn.query(
      `UPDATE orderitems SET fulfilment_status = 'Delivered', delivered_at = now() WHERE orderid = $1 AND seller_id = $2 AND fulfilment_status = 'Shipped'`, [orderid, sellerId]);
    await conn.query(`INSERT INTO order_status_history (orderid, status, note) VALUES ($1, $2, 'Seller marked their items delivered')`, [orderid, o.orderstatus]);
  });
  await settleOrder(orderid);
};

/**
 * A seller can't supply some of their items (out of stock, damaged). Those lines are cancelled, put back in stock and refunded
 * to the customer; the rest of the order carries on. If they were the only thing left in the order, the whole order is cancelled.
 */
export const cancelSellerItems = async (sellerId: number, orderid: number, reason: string): Promise<{ refunded: number; orderCancelled: boolean }> => {
  const reasonText = reason.trim().slice(0, 200);
  const pre = await client.query(
    `SELECT COUNT(*) FILTER (WHERE fulfilment_status <> 'Cancelled')::int AS live,
            COUNT(*) FILTER (WHERE fulfilment_status = 'Pending' AND seller_id = $2)::int AS mine
     FROM orderitems WHERE orderid = $1`, [orderid, sellerId]);
  if (!pre.rows[0] || pre.rows[0].mine === 0) {
    const has = (await client.query(`SELECT 1 FROM orderitems WHERE orderid = $1 AND seller_id = $2`, [orderid, sellerId])).rowCount;
    throw has ? new CheckoutError('INVALID_STATE', 'You have no unshipped items in this order to cancel.') : new CheckoutError('NOT_FOUND', 'Order not found');
  }
  // Everything left in the order is theirs and unshipped: that is simply a cancelled order.
  if (pre.rows[0].mine === pre.rows[0].live) {
    const o = (await client.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0];
    if (!['Confirmed', 'Processing'].includes(o.orderstatus)) throw new CheckoutError('INVALID_STATE', `This order is ${o.orderstatus}.`);
    await cancelOrder(orderid, { note: `Cancelled by the seller: ${reasonText}` });
    return { refunded: 0, orderCancelled: true };
  }

  let refunded = 0;
  let what = '';
  await withTransaction(async conn => {
    const o = (await conn.query(
      `SELECT o.orderstatus, o.subtotal, o.discount_amount, o.tax_amount, o.totalamount, COALESCE(o.gift_card_amount, 0) AS gift,
              p.paymentmethod, p.paymentstatus, p.paymentgateway_id, p.amount, COALESCE(p.refunded_amount, 0) AS refunded_amount, p.charge_minor, p.refunded_charge_minor
       FROM orders o JOIN payments p ON p.orderid = o.orderid WHERE o.orderid = $1 FOR UPDATE OF o, p`, [orderid])).rows[0];
    if (!o) throw new CheckoutError('NOT_FOUND', 'Order not found');
    if (!['Confirmed', 'Processing'].includes(o.orderstatus)) throw new CheckoutError('INVALID_STATE', `This order is ${o.orderstatus}.`);
    if (Number(o.gift) > 0) throw new CheckoutError('INVALID_STATE', 'This order was partly paid with a gift card, so the store has to cancel part of it. Please contact support.');
    if (o.paymentmethod === 'Card' && o.paymentstatus !== 'Confirmed' && o.paymentstatus !== 'Partially Refunded') throw new CheckoutError('INVALID_STATE', 'The payment has not cleared yet, so nothing can be refunded. Try again shortly.');

    const live = (await conn.query(
      `SELECT oi.orderitemid, oi.productid, oi.quantity, oi.sizeid, oi.colorid, oi.unit_price, oi.seller_id, oi.fulfilment_status, oi.stock_taken, p.title
       FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND oi.fulfilment_status <> 'Cancelled' FOR UPDATE OF oi`, [orderid])).rows;
    const mine = live.filter(i => i.seller_id === sellerId && i.fulfilment_status === 'Pending');
    if (!mine.length) throw new CheckoutError('INVALID_STATE', 'You have no unshipped items in this order to cancel.');
    const gross = (list: typeof live) => list.reduce((n, i) => n + Number(i.unit_price) * i.quantity, 0);
    const f = gross(mine) / gross(live);
    const goods = Number(o.subtotal) - Number(o.discount_amount) + Number(o.tax_amount);
    let refund = round2(f * goods);

    if (o.paymentmethod === 'Card') {
      refund = Math.min(refund, round2(Number(o.amount) - Number(o.refunded_amount)));
      // Refund first: if Stripe rejects it, everything here rolls back.
      if (refund > 0) await refundCardPayment(conn, { orderid, paymentgateway_id: o.paymentgateway_id, paid_amount: o.amount, refunded_amount: o.refunded_amount, charge_minor: o.charge_minor, refunded_charge_minor: o.refunded_charge_minor }, toCents(refund));
      await conn.query(`UPDATE payments SET refunded_amount = refunded_amount + $2, item_refunded = item_refunded + $2, paymentstatus = 'Partially Refunded' WHERE orderid = $1`, [orderid, refund]);
    } else {
      // Cash on delivery: nothing was collected, so the amount due just goes down.
      await conn.query(`UPDATE payments SET amount = GREATEST(0, amount - $2) WHERE orderid = $1`, [orderid, refund]);
    }
    await conn.query(
      `UPDATE orders SET subtotal = subtotal - $2, discount_amount = ROUND(discount_amount * (1 - $3::numeric), 2), tax_amount = ROUND(tax_amount * (1 - $3::numeric), 2), totalamount = GREATEST(0, totalamount - $4) WHERE orderid = $1`,
      [orderid, round2(gross(mine)), f, refund]);
    await conn.query(`UPDATE orderitems SET fulfilment_status = 'Cancelled', cancel_reason = $2 WHERE orderitemid = ANY($1::int[])`, [mine.map(i => i.orderitemid), reasonText]);
    await restoreStock(conn, mine);
    await conn.query(`INSERT INTO order_status_history (orderid, status, note) VALUES ($1, $2, $3)`, [orderid, o.orderstatus, `Seller cancelled ${mine.map(i => `${i.title} x${i.quantity}`).join(', ')}: ${reasonText}`]);
    refunded = refund;
    what = mine.map(i => `${i.title} × ${i.quantity}`).join(', ');
  });
  notifyOrder('items_cancelled', orderid, { cancelled: what, refunded, reason: reasonText });
  await settleOrder(orderid); // what is left may now be fully shipped
  return { refunded, orderCancelled: false };
};

/** One entry per parcel: who is sending it, what is in it and where it is. Platform items fall back to the order's own tracking number. */
export const orderShipments = async (orderid: number) => {
  const { rows } = await client.query(
    `SELECT s.seller_id, COALESCE(s.company_name, 'The store') AS sender, oi.fulfilment_status AS status, oi.tracking_number, oi.carrier,
            array_agg(p.title || ' × ' || oi.quantity ORDER BY oi.orderitemid) AS items
     FROM orderitems oi JOIN products p ON p.productid = oi.productid LEFT JOIN sellers s ON s.seller_id = oi.seller_id
     WHERE oi.orderid = $1 AND oi.fulfilment_status <> 'Cancelled'
     GROUP BY s.seller_id, s.company_name, oi.fulfilment_status, oi.tracking_number, oi.carrier ORDER BY MIN(oi.orderitemid)`, [orderid]);
  const ship = (await client.query(`SELECT trackingnumber, carrier FROM shipping WHERE orderid = $1 LIMIT 1`, [orderid])).rows[0];
  return rows.map(r => {
    const tracking = r.tracking_number ?? (r.status !== 'Pending' ? ship?.trackingnumber ?? null : null);
    const carrier = r.carrier ?? (r.tracking_number ? null : ship?.carrier ?? null);
    return { seller_id: r.seller_id as number | null, sender: r.sender as string, status: r.status as string, items: r.items as string[], trackingnumber: tracking as string | null, carrier: carrier as string | null, trackingurl: tracking ? trackingUrl(carrier, tracking) : null };
  });
};
