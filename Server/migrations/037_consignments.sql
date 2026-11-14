-- Stored consignments: one parcel per seller (or the store), so each can be tracked, handed to a courier and labelled.

CREATE TABLE IF NOT EXISTS consignments (
  consignmentid serial PRIMARY KEY,
  orderid integer NOT NULL REFERENCES orders(orderid) ON DELETE CASCADE,
  seller_id integer REFERENCES sellers(seller_id) ON DELETE SET NULL,
  carrier varchar(30),
  trackingnumber varchar(100),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'shipped', 'delivered', 'cancelled')),
  createdat timestamptz NOT NULL DEFAULT now(),
  shippedat timestamptz,
  deliveredat timestamptz
);
CREATE INDEX IF NOT EXISTS consignments_order_idx ON consignments (orderid);

CREATE TABLE IF NOT EXISTS consignment_items (
  consignmentid integer NOT NULL REFERENCES consignments(consignmentid) ON DELETE CASCADE,
  orderitemid integer NOT NULL REFERENCES orderitems(orderitemid) ON DELETE CASCADE,
  PRIMARY KEY (consignmentid, orderitemid)
);
CREATE INDEX IF NOT EXISTS consignment_items_item_idx ON consignment_items (orderitemid);
