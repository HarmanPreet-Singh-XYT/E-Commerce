import { Pool, PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { CheckoutError } from './errors';
import { createOrder, placeCodOrder, quote } from './orders';
import { Pricing } from './pricing';

type Db = Pool | PoolClient;

/**
 * Draft orders: an order written by the store before any money moves.
 *
 * A draft holds no stock, takes no payment, sends no email and appears in no revenue —
 * those all happen on conversion, which runs the ordinary order path so a draft order
 * behaves exactly like a checkout once it becomes real.
 */

export interface DraftItem { productid: number; colorid?: number | null; sizeid?: number | null; quantity: number }

export const loadDraft = async (db: Db, draftid: number) => {
  const draft = (await db.query(
    `SELECT d.*, COALESCE(u.email, d.email) AS contact, u.username
     FROM draft_orders d LEFT JOIN users u ON u.userid = d.userid WHERE d.draftid = $1`, [draftid])).rows[0];
  if (!draft) return null;
  const items = (await db.query(
    `SELECT i.draftitemid, i.productid, i.colorid, i.sizeid, i.quantity, p.title, p.discount AS unit_price
     FROM draft_order_items i JOIN products p ON p.productid = i.productid
     WHERE i.draftid = $1 ORDER BY i.draftitemid`, [draftid])).rows;
  return { draft, items };
};

/**
 * Prices a draft using the same `quote` the checkout uses, so the admin sees exactly what
 * the customer would be charged. Drafts are priced as cash-on-delivery by default, which
 * is also what a converted invoice order is: no card minimums get in the way.
 */
export const quoteDraft = async (db: Db, draft: { draftid: number; userid: number | null; coupon_code: string | null }): Promise<Pricing | null> => {
  // Without a customer there is no address or basket to price against.
  if (!draft.userid) return null;
  const items = (await db.query(
    `SELECT productid, colorid, sizeid, quantity FROM draft_order_items WHERE draftid = $1 ORDER BY draftitemid`, [draft.draftid])).rows;
  if (items.length === 0) return null;
  try {
    const q = await quote(db, {
      userid: draft.userid,
      items: items.map(i => ({ productid: i.productid, colorid: i.colorid, sizeid: i.sizeid, quantity: i.quantity })),
      couponCode: draft.coupon_code, method: 'cod',
    });
    return q.pricing;
  } catch {
    // A price on request, an out-of-stock line or a bad coupon makes the draft unpriceable
    // rather than broken: the list shows it without a total and the admin can fix it.
    return null;
  }
};

/** Re-prices and records the total, so the admin list can show it without pricing every row. */
export const refreshDraftTotal = async (db: Db, draftid: number): Promise<Pricing | null> => {
  const d = (await db.query(`SELECT draftid, userid, coupon_code FROM draft_orders WHERE draftid = $1`, [draftid])).rows[0];
  if (!d) return null;
  const pricing = await quoteDraft(db, d);
  await db.query(`UPDATE draft_orders SET quoted_total = $2, quoted_at = now(), updatedat = now() WHERE draftid = $1`, [draftid, pricing?.total ?? null]);
  return pricing;
};

export const addDraftItem = async (draftid: number, item: DraftItem): Promise<void> => {
  // The line is merged, not duplicated, when the same product + variant is added twice.
  await client.query(
    `INSERT INTO draft_order_items (draftid, productid, colorid, sizeid, quantity)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (draftid, productid, colorid, sizeid)
     DO UPDATE SET quantity = LEAST(99, draft_order_items.quantity + EXCLUDED.quantity)`,
    [draftid, item.productid, item.colorid ?? 0, item.sizeid ?? 0, item.quantity]);
  await refreshDraftTotal(client, draftid);
};

export const removeDraftItem = async (draftid: number, draftitemid: number): Promise<void> => {
  await client.query(`DELETE FROM draft_order_items WHERE draftid = $1 AND draftitemid = $2`, [draftid, draftitemid]);
  await refreshDraftTotal(client, draftid);
};

export const setDraftItemQuantity = async (draftid: number, draftitemid: number, quantity: number): Promise<void> => {
  if (quantity < 1) return removeDraftItem(draftid, draftitemid);
  await client.query(`UPDATE draft_order_items SET quantity = $3 WHERE draftid = $1 AND draftitemid = $2`, [draftid, draftitemid, quantity]);
  await refreshDraftTotal(client, draftid);
};

/**
 * Turns a draft into a real order. Stock is reserved and the coupon consumed here, for
 * the first time — that is the difference between a draft and an order.
 *
 * `invoice` and `cod` both become a cash-on-delivery style order (payment recorded as
 * pending, collected later); `card_link` is not converted here because the customer has
 * to pay, so the admin sends them a normal checkout instead.
 */
export const convertDraft = async (draftid: number, opts: { markPaid?: boolean } = {}): Promise<{ orderid: number }> => {
  const orderid = await withTransaction(async conn => {
    // Lock the draft and check its state inside the same transaction as the order: a double
    // click or a retry can never turn one draft into two orders or reserve stock twice.
    const draft = (await conn.query(
      `SELECT draftid, userid, coupon_code, status, payment_terms FROM draft_orders WHERE draftid = $1 FOR UPDATE`, [draftid])).rows[0];
    if (!draft) throw new CheckoutError('INVALID', 'Draft order not found');
    if (draft.status !== 'open') throw new CheckoutError('INVALID', 'This draft has already been converted or cancelled.');
    if (!draft.userid) throw new CheckoutError('ADDRESS_MISSING', 'Choose a customer for this draft before converting it.');
    if (draft.payment_terms === 'card_link') {
      throw new CheckoutError('INVALID', 'A card-link draft is paid by the customer: send them a checkout instead of converting it.');
    }
    const items = (await conn.query(
      `SELECT productid, colorid, sizeid, quantity FROM draft_order_items WHERE draftid = $1 ORDER BY draftitemid`, [draftid])).rows;
    if (items.length === 0) throw new CheckoutError('EMPTY_CART', 'Add at least one item first.');

    const { orderid } = await createOrder(conn, {
      userid: draft.userid as number,
      items: items.map(i => ({ productid: i.productid, colorid: i.colorid, sizeid: i.sizeid, quantity: i.quantity })),
      couponCode: draft.coupon_code, method: 'cod', paid: opts.markPaid === true,
    });
    const marked = await conn.query(
      `UPDATE draft_orders SET status = 'converted', converted_orderid = $2, updatedat = now() WHERE draftid = $1 AND status = 'open' RETURNING draftid`,
      [draftid, orderid]);
    if (!marked.rowCount) throw new CheckoutError('INVALID', 'This draft has already been converted or cancelled.');
    return orderid;
  });
  return { orderid };
};

export { placeCodOrder };
