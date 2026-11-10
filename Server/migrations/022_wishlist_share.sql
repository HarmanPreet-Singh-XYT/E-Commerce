-- A customer can publish a read-only link to their wishlist. One link per customer; deleting it switches sharing off.
CREATE TABLE IF NOT EXISTS wishlist_shares (
  userid integer PRIMARY KEY REFERENCES users(userid) ON DELETE CASCADE,
  token varchar(40) NOT NULL UNIQUE,
  createdat timestamptz NOT NULL DEFAULT now()
);
