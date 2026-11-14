-- Batch payouts: gather matured seller earnings over a period, then mark the run paid.

CREATE TABLE IF NOT EXISTS settlement_runs (
  runid serial PRIMARY KEY,
  period_start date NOT NULL,
  period_end date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'paid', 'cancelled')),
  total numeric(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_by integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat timestamptz NOT NULL DEFAULT now(),
  paidat timestamptz,
  CHECK (period_end >= period_start)
);
CREATE TABLE IF NOT EXISTS settlement_items (
  runid integer NOT NULL REFERENCES settlement_runs(runid) ON DELETE CASCADE,
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  orderitemid integer NOT NULL REFERENCES orderitems(orderitemid) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (runid, orderitemid)
);
CREATE INDEX IF NOT EXISTS settlement_items_seller_idx ON settlement_items (seller_id);
-- An item can only be settled once.
CREATE UNIQUE INDEX IF NOT EXISTS settlement_items_once ON settlement_items (orderitemid);
