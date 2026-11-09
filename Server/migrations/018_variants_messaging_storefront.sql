-- Per-size and per-colour stock (NULL = not tracked separately; the product's own stock still applies),
-- seller storefront details, and customer <-> seller conversations.

ALTER TABLE productsizes  ADD COLUMN IF NOT EXISTS stock integer CHECK (stock IS NULL OR stock >= 0);
ALTER TABLE productcolors ADD COLUMN IF NOT EXISTS stock integer CHECK (stock IS NULL OR stock >= 0);

ALTER TABLE sellers ADD COLUMN IF NOT EXISTS banner_url varchar(500);
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS tagline varchar(160);
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS shipping_policy text;
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS return_policy text;

CREATE TABLE IF NOT EXISTS conversations (
  conversationid serial PRIMARY KEY,
  userid integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  productid integer REFERENCES products(productid) ON DELETE SET NULL,
  orderid integer REFERENCES orders(orderid) ON DELETE SET NULL,
  subject varchar(200) NOT NULL,
  createdat timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  customer_unread integer NOT NULL DEFAULT 0,
  seller_unread integer NOT NULL DEFAULT 0,
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations (userid, last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversations_seller_idx ON conversations (seller_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS conversation_messages (
  messageid serial PRIMARY KEY,
  conversationid integer NOT NULL REFERENCES conversations(conversationid) ON DELETE CASCADE,
  sender varchar(10) NOT NULL CHECK (sender IN ('customer', 'seller', 'admin')),
  body text NOT NULL,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversation_messages_idx ON conversation_messages (conversationid, messageid);
