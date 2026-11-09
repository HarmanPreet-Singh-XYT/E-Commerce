/** An order item that still counts: not cancelled on its own (a wholly cancelled order keeps showing all its items). Needs the `oi` alias. */
export const LIVE_ITEM = `(oi.fulfilment_status <> 'Cancelled' OR EXISTS (SELECT 1 FROM orders ox WHERE ox.orderid = oi.orderid AND ox.orderstatus IN ('Cancelled','Failed')))`;

/** Share of an order's remaining money that has been refunded (0..1), ignoring refunds made for single cancelled lines. Needs aliases `o` (orders) and `p` (payments). */
export const REFUND_SHARE = `(CASE WHEN o.orderstatus = 'Refunded' THEN 1
  WHEN p.amount - COALESCE(p.item_refunded, 0) > 0
    THEN LEAST(1, GREATEST(0, COALESCE(p.refunded_amount, 0) - COALESCE(p.item_refunded, 0)) / (p.amount - COALESCE(p.item_refunded, 0)))
  ELSE 0 END)`;
