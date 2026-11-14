-- A fourth tax class for goods that are outside the tax system entirely, and a record of checkouts that started but
-- never became orders (recovery emails and a potential-revenue view in the admin).

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_tax_class_check;
ALTER TABLE products ADD CONSTRAINT products_tax_class_check CHECK (tax_class IN ('standard', 'reduced', 'zero', 'exempt'));

CREATE TABLE IF NOT EXISTS abandoned_checkouts (
  id serial PRIMARY KEY,
  userid integer REFERENCES users(userid) ON DELETE SET NULL,
  email varchar(128),
  subtotal numeric(12,2) NOT NULL DEFAULT 0,
  items jsonb,
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'recovered', 'dismissed')),
  last_activity timestamptz NOT NULL DEFAULT now(),
  createdat timestamptz NOT NULL DEFAULT now(),
  recovered_at timestamptz
);
CREATE INDEX IF NOT EXISTS abandoned_open_idx ON abandoned_checkouts (last_activity) WHERE status = 'open';
-- One open checkout per customer: repeated visits update the same row instead of piling up.
CREATE UNIQUE INDEX IF NOT EXISTS abandoned_open_user_key ON abandoned_checkouts (userid) WHERE status = 'open' AND userid IS NOT NULL;
