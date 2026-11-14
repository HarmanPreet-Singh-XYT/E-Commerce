-- Loyalty points: one settings row, an append-only ledger, and the points stored on each order.

CREATE TABLE IF NOT EXISTS loyalty_settings (
  id             boolean PRIMARY KEY DEFAULT true CHECK (id),
  spend_per_point numeric(12,2) NOT NULL DEFAULT 1,
  point_value    numeric(12,4) NOT NULL DEFAULT 0.01,
  min_redeem     integer NOT NULL DEFAULT 100,
  expiry_days    integer NOT NULL DEFAULT 365,
  silver_from    integer NOT NULL DEFAULT 500,
  gold_from      integer NOT NULL DEFAULT 2000,
  platinum_from  integer NOT NULL DEFAULT 5000,
  updatedat      timestamptz NOT NULL DEFAULT now()
);
INSERT INTO loyalty_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  loyaltyid  serial PRIMARY KEY,
  userid     integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  points     integer NOT NULL CHECK (points <> 0),
  reason     varchar(40) NOT NULL,
  reference  varchar(80) NOT NULL,
  createdat  timestamptz NOT NULL DEFAULT now(),
  expires_at date,
  UNIQUE (userid, reference)
);
CREATE INDEX IF NOT EXISTS loyalty_ledger_user_idx ON loyalty_ledger (userid, createdat DESC);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS points_used integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS points_discount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS points_earned integer NOT NULL DEFAULT 0;
