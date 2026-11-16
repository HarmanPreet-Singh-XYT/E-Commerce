-- API keys and outbound webhooks.
--
-- Until now the only credential was one shared secret for the store's own Next.js server,
-- so no ERP, 3PL, PIM or accounting tool could integrate, and nothing was ever told when
-- an order happened. Both are needed before this can be run as a platform.

CREATE TABLE IF NOT EXISTS api_keys (
  keyid        serial PRIMARY KEY,
  name         varchar(80) NOT NULL,
  -- Only the hash is stored. The key itself is shown once, when it is created.
  key_hash     varchar(64) NOT NULL UNIQUE,
  -- The first few characters, so an admin can tell two keys apart in a list.
  key_prefix   varchar(12) NOT NULL,
  -- Space-separated scopes, e.g. 'orders:read products:read'. '*' means everything.
  scopes       varchar(400) NOT NULL DEFAULT 'orders:read',
  active       boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  expires_at   timestamptz,
  created_by   integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_active_idx ON api_keys (active);

-- Endpoints the store pushes events to (an ERP, a 3PL, a data warehouse).
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  endpointid  serial PRIMARY KEY,
  url         varchar(500) NOT NULL,
  description varchar(120),
  -- Comma-separated event names, or '*' for all of them.
  events      varchar(500) NOT NULL DEFAULT '*',
  -- The HMAC signing secret. Shown once, then hashed like a key.
  secret_hash varchar(64) NOT NULL,
  secret_hint varchar(12) NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_endpoints_active_idx ON webhook_endpoints (active);

-- One row per (event, endpoint). An outbox, so an event fired inside a transaction is
-- still delivered after a crash, and a receiver being down never blocks a checkout.
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  deliveryid   bigserial PRIMARY KEY,
  endpointid   integer NOT NULL REFERENCES webhook_endpoints(endpointid) ON DELETE CASCADE,
  event        varchar(60) NOT NULL,
  payload      jsonb NOT NULL,
  status       varchar(16) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'delivered', 'failed', 'abandoned')),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   varchar(500),
  response_code integer,
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_due_idx
  ON webhook_deliveries (next_retry_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS webhook_deliveries_recent_idx
  ON webhook_deliveries (created_at DESC);
