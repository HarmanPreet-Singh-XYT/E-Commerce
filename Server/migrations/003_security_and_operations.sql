-- ---------- Sessions & OTP hardening ----------
-- Bumping token_version invalidates every JWT issued before it (password
-- change / reset), which stateless JWTs can't do on their own.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;
-- Failed reset attempts for the current OTP; the OTP dies after too many.
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_attempts integer NOT NULL DEFAULT 0;

-- ---------- Pricing range ----------
-- numeric(5,2) capped the selling price at 999.99; nothing dearer was sellable.
ALTER TABLE products ALTER COLUMN discount TYPE numeric(10,2);

-- ---------- Admin audit trail ----------
CREATE TABLE IF NOT EXISTS admin_audit_log (
  auditid   serial PRIMARY KEY,
  admin_id  integer REFERENCES users(userid) ON DELETE SET NULL,
  method    varchar(10) NOT NULL,
  path      text NOT NULL,
  status    integer NOT NULL,
  body      jsonb,
  ip        varchar(64),
  createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log(createdat DESC);

-- ---------- Shipping rates by destination country ----------
-- '*' is the default row. A country row overrides it. No match falls back to
-- the SHIPPING_FLAT / FREE_SHIPPING_THRESHOLD environment settings.
CREATE TABLE IF NOT EXISTS shipping_rates (
  rateid    serial PRIMARY KEY,
  country   varchar(56) NOT NULL,
  label     varchar(100),
  rate      numeric(10,2) NOT NULL CHECK (rate >= 0),
  free_over numeric(10,2) CHECK (free_over IS NULL OR free_over >= 0),
  active    boolean NOT NULL DEFAULT true,
  createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS shipping_rates_country_uniq ON shipping_rates (lower(country));

-- ---------- Abandoned-cart reminders (one per cart state) ----------
CREATE TABLE IF NOT EXISTS cart_reminders (
  userid  integer PRIMARY KEY REFERENCES users(userid) ON DELETE CASCADE,
  sent_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Housekeeping ----------
CREATE INDEX IF NOT EXISTS checkout_sessions_created_idx ON checkout_sessions(createdat);
