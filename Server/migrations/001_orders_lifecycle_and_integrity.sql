-- Aligns the schema with the application code and adds the order lifecycle.
-- The original ecommerce.sql dump has integer order/payment/shipping IDs
-- but orderitems.orderitemid had no default, so every insert needed a
-- hand-generated ID. IDs now come from sequences.

-- ---------- ID generation ----------
CREATE SEQUENCE IF NOT EXISTS orderitems_orderitemid_seq OWNED BY orderitems.orderitemid;
SELECT setval('orderitems_orderitemid_seq', GREATEST((SELECT COALESCE(MAX(orderitemid), 0) FROM orderitems), 1));
ALTER TABLE orderitems ALTER COLUMN orderitemid SET DEFAULT nextval('orderitems_orderitemid_seq');

-- The dump predates 6-digit OTPs stored as "CODE:expiryEpochMs".
ALTER TABLE users ALTER COLUMN otp TYPE varchar(32);

-- ---------- Orders: pricing breakdown + lifecycle ----------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS subtotal        numeric(10,2),
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount      numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coupon_code     varchar(50),
  ADD COLUMN IF NOT EXISTS cancelled_at    timestamp,
  ADD COLUMN IF NOT EXISTS delivered_at    timestamp;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (orderstatus IN (
  'Pending','Confirmed','Processing','Shipped','Delivered','Cancelled','Failed','Refunded'
));

CREATE TABLE IF NOT EXISTS order_status_history (
  historyid  serial PRIMARY KEY,
  orderid    integer NOT NULL REFERENCES orders(orderid) ON DELETE CASCADE,
  status     varchar(50) NOT NULL,
  note       text,
  changed_by integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat  timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS order_status_history_order_idx ON order_status_history(orderid);

-- Price actually charged per unit, so later price edits don't rewrite history.
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS unit_price numeric(10,2);

CREATE INDEX IF NOT EXISTS orders_userid_idx ON orders(userid);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(orderstatus);
CREATE INDEX IF NOT EXISTS orderitems_orderid_idx ON orderitems(orderid);

-- ---------- Payments ----------
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS refunded_amount numeric(10,2) NOT NULL DEFAULT 0;
-- One payment row per Stripe PaymentIntent: this is what makes order
-- creation idempotent between the browser callback and the webhook.
CREATE UNIQUE INDEX IF NOT EXISTS payments_gateway_id_uniq
  ON payments(paymentgateway_id) WHERE paymentgateway_id IS NOT NULL;

-- Processed Stripe webhook events (replay protection).
CREATE TABLE IF NOT EXISTS stripe_events (
  event_id     varchar(255) PRIMARY KEY,
  type         varchar(100) NOT NULL,
  processed_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Server-side snapshot of what a PaymentIntent is paying for. The client
-- never gets to say what was bought or what status the payment has.
CREATE TABLE IF NOT EXISTS checkout_sessions (
  intent_id   varchar(255) PRIMARY KEY,
  userid      integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  items       jsonb NOT NULL,
  coupon_code varchar(50),
  pricing     jsonb NOT NULL,
  source      varchar(10) NOT NULL CHECK (source IN ('product','cart')),
  createdat   timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Stock ----------
UPDATE products SET stock = 0 WHERE stock < 0;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_stock_nonneg;
ALTER TABLE products ADD CONSTRAINT products_stock_nonneg CHECK (stock >= 0);

-- ---------- Coupons ----------
ALTER TABLE coupons
  ADD COLUMN IF NOT EXISTS active        boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_public     boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS free_shipping boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS usage_limit   integer,
  ADD COLUMN IF NOT EXISTS used_count    integer NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS usercoupons_user_coupon_uniq ON usercoupons(userid, couponid);

-- ---------- Returns ----------
CREATE TABLE IF NOT EXISTS return_requests (
  returnid   serial PRIMARY KEY,
  orderid    integer NOT NULL REFERENCES orders(orderid) ON DELETE CASCADE,
  userid     integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  reason     text NOT NULL,
  status     varchar(20) NOT NULL DEFAULT 'Requested'
             CHECK (status IN ('Requested','Approved','Rejected','Received','Refunded')),
  admin_note text,
  createdat  timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedat  timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- At most one open return per order.
CREATE UNIQUE INDEX IF NOT EXISTS return_requests_open_uniq
  ON return_requests(orderid) WHERE status IN ('Requested','Approved','Received');

-- ---------- Email notification log ----------
CREATE TABLE IF NOT EXISTS email_log (
  emailid   serial PRIMARY KEY,
  recipient varchar(255) NOT NULL,
  template  varchar(50) NOT NULL,
  subject   varchar(255) NOT NULL,
  status    varchar(10) NOT NULL CHECK (status IN ('sent','failed','skipped')),
  error     text,
  createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
