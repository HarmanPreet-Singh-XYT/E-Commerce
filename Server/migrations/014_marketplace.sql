-- Multi-seller marketplace: seller accounts, per-seller fulfilment of order items, earnings and payouts.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS userid integer REFERENCES users(userid);
CREATE UNIQUE INDEX IF NOT EXISTS sellers_userid_key ON sellers(userid) WHERE userid IS NOT NULL;
-- Sellers that already exist were created by an admin as plain labels, so they start approved.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS status varchar(12) NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected','suspended'));
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS commission_percent numeric(5,2) CHECK (commission_percent IS NULL OR (commission_percent >= 0 AND commission_percent <= 100));
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS payout_details text;
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS applied_at timestamptz DEFAULT now();
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS decision_note text;

-- Why a product is hidden, so reinstating a seller only restores what the suspension hid.
ALTER TABLE products ADD COLUMN IF NOT EXISTS archive_reason varchar(20);
UPDATE products SET archive_reason = 'admin' WHERE archived_at IS NOT NULL AND archive_reason IS NULL;

ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS seller_id integer REFERENCES sellers(seller_id);
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS commission_percent numeric(5,2);
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS seller_earning numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS fulfilment_status varchar(12) NOT NULL DEFAULT 'Pending' CHECK (fulfilment_status IN ('Pending','Shipped','Delivered','Cancelled'));
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS tracking_number varchar(100);
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS carrier varchar(30);
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS shipped_at timestamptz;
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
CREATE INDEX IF NOT EXISTS orderitems_seller_idx ON orderitems(seller_id) WHERE seller_id IS NOT NULL;

-- Orders placed before this migration: carry their state onto the items.
UPDATE orderitems oi SET fulfilment_status = CASE o.orderstatus
    WHEN 'Delivered' THEN 'Delivered' WHEN 'Shipped' THEN 'Shipped'
    WHEN 'Cancelled' THEN 'Cancelled' WHEN 'Failed' THEN 'Cancelled' ELSE 'Pending' END
  FROM orders o WHERE o.orderid = oi.orderid;

CREATE TABLE IF NOT EXISTS seller_payouts (
  payoutid   serial PRIMARY KEY,
  seller_id  integer NOT NULL REFERENCES sellers(seller_id),
  amount     numeric(12,2) NOT NULL CHECK (amount > 0),
  method     varchar(40) NOT NULL,
  reference  varchar(120),
  note       text,
  created_by integer REFERENCES users(userid),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_payouts_seller_idx ON seller_payouts(seller_id);
