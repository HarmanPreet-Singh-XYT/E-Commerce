-- Stock by location and transfers between them. `products.stock` stays the aggregate; inventory_levels says where it is.

CREATE TABLE IF NOT EXISTS locations (
  locationid serial PRIMARY KEY,
  name varchar(80) NOT NULL,
  address varchar(255),
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS locations_name_key ON locations (lower(name));
INSERT INTO locations (name, address, is_default, active)
SELECT 'Main warehouse', '', true, true WHERE NOT EXISTS (SELECT 1 FROM locations);
-- Exactly one default.
CREATE UNIQUE INDEX IF NOT EXISTS locations_one_default ON locations (is_default) WHERE is_default;

CREATE TABLE IF NOT EXISTS inventory_levels (
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  locationid integer NOT NULL REFERENCES locations(locationid) ON DELETE CASCADE,
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  PRIMARY KEY (productid, locationid)
);
CREATE INDEX IF NOT EXISTS inventory_levels_location_idx ON inventory_levels (locationid);

INSERT INTO inventory_levels (productid, locationid, stock)
SELECT p.productid, l.locationid, p.stock
FROM products p CROSS JOIN locations l
WHERE l.is_default
  AND NOT EXISTS (SELECT 1 FROM inventory_levels il WHERE il.productid = p.productid AND il.locationid = l.locationid);

CREATE TABLE IF NOT EXISTS stock_transfers (
  transferid serial PRIMARY KEY,
  from_location integer NOT NULL REFERENCES locations(locationid),
  to_location integer NOT NULL REFERENCES locations(locationid),
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'in_transit', 'completed', 'cancelled')),
  note varchar(500),
  created_by integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat timestamptz NOT NULL DEFAULT now(),
  completedat timestamptz,
  CHECK (from_location <> to_location)
);
CREATE INDEX IF NOT EXISTS stock_transfers_status_idx ON stock_transfers (status);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  transferid integer NOT NULL REFERENCES stock_transfers(transferid) ON DELETE CASCADE,
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (transferid, productid)
);
