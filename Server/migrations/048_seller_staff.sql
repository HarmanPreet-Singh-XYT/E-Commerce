-- A seller's own team: a customer account can work inside one seller shop with a set of permissions.

CREATE TABLE IF NOT EXISTS seller_staff (
  staffid serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  userid integer NOT NULL UNIQUE REFERENCES users(userid) ON DELETE CASCADE,
  position varchar(60),
  permissions jsonb NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_staff_seller_idx ON seller_staff (seller_id);
