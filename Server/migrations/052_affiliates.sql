-- Affiliate programme: applications, tracked links, conversions and payouts.

CREATE TABLE IF NOT EXISTS affiliates (
  affiliateid        serial PRIMARY KEY,
  userid             integer NOT NULL UNIQUE REFERENCES users(userid) ON DELETE CASCADE,
  code               varchar(32) NOT NULL UNIQUE,
  status             varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  commission_percent numeric(5,2) CHECK (commission_percent IS NULL OR (commission_percent >= 0 AND commission_percent <= 100)),
  payout_details     text,
  decision_note      varchar(500),
  applied_at         timestamptz NOT NULL DEFAULT now(),
  decided_at         timestamptz
);
CREATE INDEX IF NOT EXISTS affiliates_status_idx ON affiliates (status);

CREATE TABLE IF NOT EXISTS affiliate_payouts (
  payoutid   serial PRIMARY KEY,
  affiliateid integer NOT NULL REFERENCES affiliates(affiliateid) ON DELETE CASCADE,
  amount     numeric(12,2) NOT NULL CHECK (amount > 0),
  method     varchar(40) NOT NULL,
  reference  varchar(120),
  note       text,
  created_by integer REFERENCES users(userid),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS affiliate_payouts_affiliate_idx ON affiliate_payouts (affiliateid);

CREATE TABLE IF NOT EXISTS affiliate_conversions (
  conversionid serial PRIMARY KEY,
  affiliateid  integer NOT NULL REFERENCES affiliates(affiliateid) ON DELETE CASCADE,
  orderid      integer NOT NULL UNIQUE REFERENCES orders(orderid) ON DELETE CASCADE,
  order_total  numeric(12,2) NOT NULL,
  commission   numeric(12,2) NOT NULL,
  status       varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','paid','cancelled')),
  payoutid     integer REFERENCES affiliate_payouts(payoutid) ON DELETE SET NULL,
  createdat    timestamptz NOT NULL DEFAULT now(),
  approved_at  timestamptz
);
CREATE INDEX IF NOT EXISTS affiliate_conversions_affiliate_idx ON affiliate_conversions (affiliateid, status);

CREATE TABLE IF NOT EXISTS affiliate_clicks (
  clickid     serial PRIMARY KEY,
  affiliateid integer NOT NULL REFERENCES affiliates(affiliateid) ON DELETE CASCADE,
  code        varchar(32) NOT NULL,
  ip_hash     varchar(64),
  user_agent  varchar(255),
  referer     varchar(255),
  createdat   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS affiliate_clicks_affiliate_idx ON affiliate_clicks (affiliateid, createdat DESC);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS affiliate_id integer REFERENCES affiliates(affiliateid) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS affiliate_code varchar(32);
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS affiliate_code varchar(32);
