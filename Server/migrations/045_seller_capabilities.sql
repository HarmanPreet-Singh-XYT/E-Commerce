-- Capability overrides per seller, and the requests that produce them.

CREATE TABLE IF NOT EXISTS seller_capability_overrides (
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  capability varchar(40) NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updatedat timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, capability)
);

CREATE TABLE IF NOT EXISTS seller_access_requests (
  requestid serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  capability varchar(40) NOT NULL,
  reason varchar(1000),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by integer REFERENCES users(userid) ON DELETE SET NULL,
  decided_at timestamptz,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_access_requests_status_idx ON seller_access_requests (status, createdat);
