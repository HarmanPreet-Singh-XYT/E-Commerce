-- "Price on request": shoppers ask, staff answer with an offer, the shopper accepts or declines.

ALTER TABLE products ADD COLUMN IF NOT EXISTS price_on_request boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS quotes (
  quoteid serial PRIMARY KEY,
  userid integer REFERENCES users(userid) ON DELETE SET NULL,
  email varchar(128) NOT NULL,
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0 AND quantity <= 99),
  message varchar(2000),
  status varchar(20) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'offer_sent', 'accepted', 'declined', 'closed')),
  offered_price numeric(12,2) CHECK (offered_price IS NULL OR offered_price >= 0),
  admin_note varchar(2000),
  accepted_at timestamptz,
  createdat timestamptz NOT NULL DEFAULT now(),
  updatedat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quotes_status_idx ON quotes (status, createdat);
CREATE INDEX IF NOT EXISTS quotes_product_idx ON quotes (productid);
