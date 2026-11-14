-- Structured product specifications (shown in the product page's Specifications tab) and merchant replies to reviews.

CREATE TABLE IF NOT EXISTS product_specs (
  specid serial PRIMARY KEY,
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  group_name varchar(80),
  label varchar(120) NOT NULL,
  value varchar(1000) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_specs_product_idx ON product_specs (productid, sort_order, specid);

-- One public response from the store per review. Internal author kept for accountability.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_text text;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS replied_at timestamptz;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS replied_by integer REFERENCES users(userid) ON DELETE SET NULL;
