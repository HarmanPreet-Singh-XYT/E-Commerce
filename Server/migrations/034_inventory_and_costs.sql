-- Inventory depth (identifiers, cost, shipping/customs data, sales channels, backorders) and the
-- cost snapshot finance needs to report profit. Locations and transfers follow in a later migration.

ALTER TABLE products ADD COLUMN IF NOT EXISTS sku varchar(64);
ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode varchar(64);
ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_price numeric(12,2) CHECK (cost_price IS NULL OR cost_price >= 0);
ALTER TABLE products ADD COLUMN IF NOT EXISTS track_inventory boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN IF NOT EXISTS allow_backorder boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS weight_grams integer CHECK (weight_grams IS NULL OR (weight_grams >= 0 AND weight_grams <= 1_000_000));
ALTER TABLE products ADD COLUMN IF NOT EXISTS length_mm integer CHECK (length_mm IS NULL OR (length_mm >= 0 AND length_mm <= 100_000));
ALTER TABLE products ADD COLUMN IF NOT EXISTS width_mm integer CHECK (width_mm IS NULL OR (width_mm >= 0 AND width_mm <= 100_000));
ALTER TABLE products ADD COLUMN IF NOT EXISTS height_mm integer CHECK (height_mm IS NULL OR (height_mm >= 0 AND height_mm <= 100_000));
ALTER TABLE products ADD COLUMN IF NOT EXISTS country_of_origin varchar(56);
ALTER TABLE products ADD COLUMN IF NOT EXISTS hs_code varchar(20);
ALTER TABLE products ADD COLUMN IF NOT EXISTS customs_description varchar(500);
ALTER TABLE products ADD COLUMN IF NOT EXISTS online_store boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN IF NOT EXISTS pos_channel boolean NOT NULL DEFAULT true;

-- SKUs and barcodes must be unique when present (NULL means "not set").
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_key ON products (lower(sku)) WHERE sku IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_key ON products (barcode) WHERE barcode IS NOT NULL;

-- The cost of the goods at the moment of sale, so a later cost change never rewrites past profit.
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS cost_price numeric(12,2) CHECK (cost_price IS NULL OR cost_price >= 0);

-- Manual business expenses (rent, salaries, advertising) that profit reporting subtracts.
CREATE TABLE IF NOT EXISTS expenses (
  expenseid serial PRIMARY KEY,
  category varchar(60) NOT NULL,
  description varchar(255),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  spent_on date NOT NULL DEFAULT CURRENT_DATE,
  created_by integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_date_idx ON expenses (spent_on);
