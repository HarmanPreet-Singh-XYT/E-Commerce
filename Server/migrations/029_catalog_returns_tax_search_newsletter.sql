-- Brands and collections, per-product return rules and tax class, email retries, a search log and a newsletter list.

-- ---------- Brands and collections ----------
CREATE TABLE IF NOT EXISTS brands (
  brandid serial PRIMARY KEY,
  name varchar(80) NOT NULL,
  slug varchar(90) NOT NULL,
  description text,
  featured boolean NOT NULL DEFAULT false,
  createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS brands_slug_key ON brands (lower(slug));
CREATE UNIQUE INDEX IF NOT EXISTS brands_name_key ON brands (lower(name));
ALTER TABLE products ADD COLUMN IF NOT EXISTS brandid integer REFERENCES brands(brandid) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS products_brand_idx ON products (brandid);

CREATE TABLE IF NOT EXISTS collections (
  collectionid serial PRIMARY KEY,
  name varchar(80) NOT NULL,
  slug varchar(90) NOT NULL,
  description text,
  active boolean NOT NULL DEFAULT true,
  createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS collections_slug_key ON collections (lower(slug));
CREATE TABLE IF NOT EXISTS collection_products (
  collectionid integer NOT NULL REFERENCES collections(collectionid) ON DELETE CASCADE,
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  PRIMARY KEY (collectionid, productid)
);
CREATE INDEX IF NOT EXISTS collection_products_product_idx ON collection_products (productid);

-- ---------- Return rules and tax class per product ----------
-- NULL return window = the store's default. A final-sale product cannot be returned.
ALTER TABLE products ADD COLUMN IF NOT EXISTS return_window_days integer CHECK (return_window_days IS NULL OR (return_window_days >= 0 AND return_window_days <= 365));
ALTER TABLE products ADD COLUMN IF NOT EXISTS final_sale boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS tax_class varchar(10) NOT NULL DEFAULT 'standard' CHECK (tax_class IN ('standard', 'reduced', 'zero'));

-- ---------- Email retries ----------
-- Order emails keep what is needed to build them again, so a failed send can be retried (by hand or by housekeeping).
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS payload jsonb;
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 1;
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
CREATE INDEX IF NOT EXISTS email_log_retry_idx ON email_log (next_retry_at) WHERE status = 'failed' AND payload IS NOT NULL;

-- ---------- Search log (what shoppers look for, and what they do not find) ----------
CREATE TABLE IF NOT EXISTS search_log (
  searchid bigserial PRIMARY KEY,
  term varchar(100) NOT NULL,
  results integer NOT NULL,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_log_created_idx ON search_log (createdat);

-- ---------- Newsletter ----------
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  subscriberid serial PRIMARY KEY,
  email varchar(128) NOT NULL,
  subscribed_at timestamptz NOT NULL DEFAULT now(),
  unsubscribed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_email_key ON newsletter_subscribers (lower(email));
