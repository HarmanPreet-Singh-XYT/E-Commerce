import { client } from '../data/DB';
import type { AiTool } from './ai';
import { baseCode } from './currency';
import { findChatProducts, type ChatProduct } from './chatCatalog';
import { LIVE_ITEM } from './sql';

/**
 * What the storefront assistant may look up. Everything here is read-only, and
 * the shopper's id comes from their verified session, never from the model, so
 * a manipulated prompt cannot reach another customer's cart or orders.
 */
const SEARCH: AiTool = {
  name: 'search_products',
  description: 'Search the store catalogue by words (name, type, material, colour). Use this before recommending, comparing or quoting the price of any product.',
  parameters: { type: 'object', properties: { query: { type: 'string', description: 'What the shopper wants, e.g. "leather jacket"' }, max_price: { type: 'number', description: 'Only products at or under this price' } }, required: ['query'] },
};
const CART: AiTool = { name: 'get_cart', description: "The signed-in shopper's current cart: items, quantities and prices.", parameters: { type: 'object', properties: {} } };
const ORDERS: AiTool = { name: 'list_my_orders', description: "The signed-in shopper's most recent orders (up to 5) with status and total.", parameters: { type: 'object', properties: {} } };
const ORDER: AiTool = {
  name: 'get_order',
  description: "Details of one of the signed-in shopper's own orders: status, items, payment status, tracking and delivery.",
  parameters: { type: 'object', properties: { order_id: { type: 'integer', description: 'The order number' } }, required: ['order_id'] },
};

export const chatToolsFor = (signedIn: boolean): AiTool[] => (signedIn ? [SEARCH, CART, ORDERS, ORDER] : [SEARCH]);

const money = (v: unknown) => Number(Number(v).toFixed(2));

export const makeChatToolRunner = (userId: number | null) => {
  /** Products the model looked up, in order, so the widget can show them as cards. */
  const shown = new Map<number, ChatProduct>();

  const run = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (name === 'search_products') {
      const query = String(args.query ?? '').slice(0, 200);
      const found = await findChatProducts(query, 4, Number(args.max_price) || null);
      for (const p of found) if (shown.size < 4) shown.set(p.productid, p);
      return found.length
        ? { currency: baseCode(), products: found.map(p => ({ id: p.productid, name: p.title.replace(/\s+/g, ' ').slice(0, 80), price: p.price, in_stock: p.instock })) }
        : { products: [], note: 'No matching products.' };
    }
    if (userId === null) return { error: 'The shopper is not signed in. Ask them to sign in to see their cart or orders.' };

    if (name === 'get_cart') {
      const rows = (await client.query(
        `SELECT p.productid, p.title, c.quantity,
                COALESCE((SELECT v.price FROM product_variants v WHERE v.productid = p.productid AND v.colorid = c.colorid AND v.sizeid = c.sizeid), p.discount) AS unit_price,
                ps.sizename, pc.colorname, p.stock, p.track_inventory, p.allow_backorder, p.preorder_enabled,
                ps.instock AS size_instock, ps.stock AS size_stock, pc.stock AS color_stock,
                (SELECT v.stock FROM product_variants v WHERE v.productid = p.productid AND v.colorid = c.colorid AND v.sizeid = c.sizeid) AS combo_stock
         FROM cartitems c JOIN products p ON p.productid = c.productid
         LEFT JOIN productsizes ps ON ps.sizeid = c.sizeid AND ps.productid = p.productid
         LEFT JOIN productcolors pc ON pc.colorid = c.colorid AND pc.productid = p.productid
         WHERE c.userid = $1 AND p.archived_at IS NULL ORDER BY c.cartitemid`, [userId])).rows;
      const inStock = (r: any) => {
        if (r.track_inventory === false || r.allow_backorder === true || r.preorder_enabled === true) return true;
        if (r.size_instock === false) return false;
        const pools = [r.stock, r.size_stock, r.color_stock, r.combo_stock]
          .filter(v => v !== null && v !== undefined).map(Number);
        return pools.every(v => v >= Number(r.quantity));
      };
      const items = rows.map(r => ({ id: r.productid, name: String(r.title).replace(/\s+/g, ' ').slice(0, 80), quantity: r.quantity, unit_price: money(r.unit_price), line_total: money(Number(r.unit_price) * r.quantity), size: r.sizename ?? null, colour: r.colorname ?? null, in_stock: inStock(r) }));
      return { currency: baseCode(), items, subtotal: money(items.reduce((n, i) => n + i.line_total, 0)), note: 'Shipping, tax and discounts are worked out at checkout.' };
    }

    if (name === 'list_my_orders') {
      const rows = (await client.query(
        `SELECT o.orderid, o.orderstatus, o.totalamount, o.createdat,
                (SELECT COUNT(*)::int FROM orderitems oi WHERE oi.orderid = o.orderid AND ${LIVE_ITEM}) AS items,
                (SELECT pr.title FROM orderitems oi JOIN products pr ON pr.productid = oi.productid WHERE oi.orderid = o.orderid AND ${LIVE_ITEM} ORDER BY oi.orderitemid LIMIT 1) AS first_item
         FROM orders o WHERE o.userid = $1 ORDER BY o.createdat DESC LIMIT 5`, [userId])).rows;
      return { currency: baseCode(), orders: rows.map(r => ({ order_id: r.orderid, status: r.orderstatus, total: money(r.totalamount), placed: r.createdat, item_count: r.items, first_item: String(r.first_item ?? '').slice(0, 80) })) };
    }

    if (name === 'get_order') {
      const id = Number(args.order_id);
      if (!Number.isInteger(id) || id < 1) return { error: 'Give a valid order number.' };
      // Ownership is part of the query itself: someone else's order looks exactly like one that does not exist.
      const o = (await client.query(
        `SELECT o.orderid, o.orderstatus, o.totalamount, o.subtotal, o.discount_amount, o.createdat, o.delivered_at, o.balance_due,
                (SELECT p.paymentmethod FROM payments p WHERE p.orderid = o.orderid LIMIT 1) AS payment_method,
                (SELECT p.paymentstatus FROM payments p WHERE p.orderid = o.orderid LIMIT 1) AS payment_status,
                (SELECT COALESCE(SUM(p.refunded_amount),0) FROM payments p WHERE p.orderid = o.orderid) AS refunded
         FROM orders o WHERE o.orderid = $1 AND o.userid = $2`, [id, userId])).rows[0];
      if (!o) return { error: 'No order with that number on this account.' };
      const items = (await client.query(
        `SELECT pr.title, oi.quantity, oi.unit_price, oi.fulfilment_status, COALESCE(oi.tracking_number, s.trackingnumber) AS tracking, COALESCE(oi.carrier, s.carrier) AS carrier,
                s.shippingmethod, s.deliveredat AS estimated_delivery
         FROM orderitems oi JOIN products pr ON pr.productid = oi.productid LEFT JOIN shipping s ON s.shippingid = oi.shippingid
         WHERE oi.orderid = $1 AND ${LIVE_ITEM} ORDER BY oi.orderitemid`, [id])).rows;
      return {
        currency: baseCode(), order_id: o.orderid, status: o.orderstatus, placed: o.createdat, delivered_on: o.delivered_at ?? null,
        total: money(o.totalamount), subtotal: o.subtotal === null ? null : money(o.subtotal), discount: money(o.discount_amount ?? 0), refunded: money(o.refunded),
        balance_still_due: Number(o.balance_due) > 0 ? money(o.balance_due) : null,
        payment: { method: o.payment_method ?? null, status: o.payment_status ?? null },
        items: items.map(i => ({ name: String(i.title).replace(/\s+/g, ' ').slice(0, 80), quantity: i.quantity, unit_price: i.unit_price === null ? null : money(i.unit_price), status: i.fulfilment_status, tracking_number: i.tracking ?? null, carrier: i.carrier ?? null, shipping_method: i.shippingmethod ?? null, estimated_delivery: i.estimated_delivery ?? null })),
      };
    }
    return { error: 'Unknown lookup.' };
  };
  return { run, shown: () => [...shown.values()] };
};
