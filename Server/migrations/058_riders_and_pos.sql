-- Delivery riders, zones, dispatch, and in-store point-of-sale sales.

CREATE TABLE IF NOT EXISTS delivery_zones (
  zoneid        serial PRIMARY KEY,
  name          varchar(80) NOT NULL,
  city          varchar(80),
  postal_prefix varchar(12),
  fee           numeric(10,2) NOT NULL DEFAULT 0 CHECK (fee >= 0),
  active        boolean NOT NULL DEFAULT true,
  createdat     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS riders (
  riderid        serial PRIMARY KEY,
  userid         integer NOT NULL UNIQUE REFERENCES users(userid) ON DELETE CASCADE,
  phone          varchar(32),
  vehicle        varchar(40),
  payout_details text,
  status         varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  decision_note  varchar(500),
  applied_at     timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz
);
CREATE INDEX IF NOT EXISTS riders_status_idx ON riders (status);

CREATE TABLE IF NOT EXISTS delivery_assignments (
  assignmentid serial PRIMARY KEY,
  orderid      integer NOT NULL UNIQUE REFERENCES orders(orderid) ON DELETE CASCADE,
  rider_id     integer NOT NULL REFERENCES riders(riderid) ON DELETE CASCADE,
  zone_id      integer REFERENCES delivery_zones(zoneid) ON DELETE SET NULL,
  status       varchar(20) NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','picked_up','delivered','failed')),
  cash_due     numeric(12,2) NOT NULL DEFAULT 0,
  cash_collected numeric(12,2) NOT NULL DEFAULT 0,
  note         varchar(500),
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX IF NOT EXISTS delivery_assignments_rider_idx ON delivery_assignments (rider_id, status);

CREATE TABLE IF NOT EXISTS pos_sales (
  saleid          serial PRIMARY KEY,
  cashier_userid  integer REFERENCES users(userid) ON DELETE SET NULL,
  customer_userid integer REFERENCES users(userid) ON DELETE SET NULL,
  payment_method  varchar(20) NOT NULL CHECK (payment_method IN ('cash','card','transfer')),
  subtotal        numeric(12,2) NOT NULL,
  tax             numeric(12,2) NOT NULL,
  total           numeric(12,2) NOT NULL,
  note            varchar(500),
  createdat       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pos_sale_items (
  saleitemid serial PRIMARY KEY,
  saleid     integer NOT NULL REFERENCES pos_sales(saleid) ON DELETE CASCADE,
  productid  integer REFERENCES products(productid) ON DELETE SET NULL,
  title      varchar(255) NOT NULL,
  quantity   integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(10,2) NOT NULL,
  line_total numeric(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_sale_items_sale_idx ON pos_sale_items (saleid);
