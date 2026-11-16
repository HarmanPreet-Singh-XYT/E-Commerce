-- Draft orders: an order the store writes on a customer's behalf before any money
-- changes hands (a phone order, a sales rep, a wholesale PO, an invoice-me request).
--
-- Deliberately a separate table rather than an unpaid row in `orders`: a draft must not
-- reserve stock, appear in revenue, trigger emails, earn loyalty or enter settlements.
-- Converting a draft runs the normal order path, so tax, stock and the money trail all
-- behave exactly as they do for a checkout.

CREATE TABLE IF NOT EXISTS draft_orders (
  draftid       serial PRIMARY KEY,
  -- Who it is for. Null until the admin picks a customer; an email alone is enough to start.
  userid        integer REFERENCES users(userid) ON DELETE SET NULL,
  email         varchar(128),
  note          text,
  -- How it will be paid once converted: cash on delivery, an invoice paid later, or a card link.
  payment_terms varchar(20) NOT NULL DEFAULT 'cod' CHECK (payment_terms IN ('cod', 'invoice', 'card_link')),
  status        varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'converted', 'cancelled')),
  coupon_code   varchar(50),
  -- The last quote computed for this draft, so the admin list can show a total without
  -- re-pricing every row. The authoritative figure is always recomputed on conversion.
  quoted_total  numeric(12,2),
  quoted_at     timestamptz,
  converted_orderid integer REFERENCES orders(orderid) ON DELETE SET NULL,
  created_by    integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat     timestamptz NOT NULL DEFAULT now(),
  updatedat     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS draft_orders_status_idx ON draft_orders (status, createdat DESC);
CREATE INDEX IF NOT EXISTS draft_orders_user_idx ON draft_orders (userid);

CREATE TABLE IF NOT EXISTS draft_order_items (
  draftitemid serial PRIMARY KEY,
  draftid     integer NOT NULL REFERENCES draft_orders(draftid) ON DELETE CASCADE,
  productid   integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  -- 0 means "this product has no colour / no size", the same convention the rest of the
  -- schema uses. Deliberately NOT NULL: Postgres treats every NULL as distinct in a unique
  -- index, so nullable columns would let the same line be added twice instead of merging.
  colorid     integer NOT NULL DEFAULT 0,
  sizeid      integer NOT NULL DEFAULT 0,
  quantity    integer NOT NULL CHECK (quantity > 0 AND quantity <= 99)
);
CREATE UNIQUE INDEX IF NOT EXISTS draft_order_items_line_key
  ON draft_order_items (draftid, productid, colorid, sizeid);
CREATE INDEX IF NOT EXISTS draft_order_items_draft_idx ON draft_order_items (draftid);
