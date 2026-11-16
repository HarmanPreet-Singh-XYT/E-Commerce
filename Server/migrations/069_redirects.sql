-- URL redirects.
--
-- Renaming a product or category broke every link to its old address, and there was no
-- way to point the old path at the new one, so shared links and search results 404'd.

CREATE TABLE IF NOT EXISTS redirects (
  redirectid serial PRIMARY KEY,
  -- The path that should now go somewhere else, e.g. '/product/123'. Stored without a host.
  from_path  varchar(255) NOT NULL,
  -- Where to send it: an internal path ('/product/456') or a full external URL.
  to_path    varchar(500) NOT NULL,
  -- 301 is permanent (search engines move the ranking); 302 is temporary.
  status     integer NOT NULL DEFAULT 301 CHECK (status IN (301, 302)),
  hits       integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  createdat  timestamptz NOT NULL DEFAULT now()
);
-- One live redirect per path: a second would be ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS redirects_from_key ON redirects (lower(from_path)) WHERE active;
CREATE INDEX IF NOT EXISTS redirects_active_idx ON redirects (active);
