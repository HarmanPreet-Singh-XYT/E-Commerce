-- Pre-orders: sell before release, optionally taking a deposit now and the balance on the release date.

ALTER TABLE products ADD COLUMN IF NOT EXISTS preorder_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS preorder_release_date date;
ALTER TABLE products ADD COLUMN IF NOT EXISTS preorder_deposit_percent integer
  CHECK (preorder_deposit_percent IS NULL OR (preorder_deposit_percent >= 0 AND preorder_deposit_percent <= 100));

ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_preorder boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS preorder_release_date date;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_due numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_paid_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_requested_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_payment_intent varchar(255);
CREATE INDEX IF NOT EXISTS orders_preorder_due_idx ON orders (preorder_release_date)
  WHERE is_preorder AND balance_due > 0 AND balance_paid_at IS NULL;
