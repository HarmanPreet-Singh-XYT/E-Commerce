-- Order risk checks.
--
-- There were no fraud controls at all: Stripe was called with automatic payment methods
-- and nothing else, so velocity abuse (many orders in minutes, repeated failures, a run of
-- high-value orders from one account or address) went unnoticed until settlement.

CREATE TABLE IF NOT EXISTS order_risk (
  orderid    integer PRIMARY KEY REFERENCES orders(orderid) ON DELETE CASCADE,
  -- 0-100. Higher is riskier; the store decides at what point to hold an order.
  score      integer NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  level      varchar(10) NOT NULL DEFAULT 'low' CHECK (level IN ('low', 'medium', 'high')),
  -- Why the score was given, so a support agent can judge it rather than trust a number.
  reasons    jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Whether an admin has looked at it, and what they decided.
  reviewed_by integer REFERENCES users(userid) ON DELETE SET NULL,
  reviewed_at timestamptz,
  decision   varchar(20) CHECK (decision IN ('approve', 'hold', 'cancel')),
  note       varchar(500),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_risk_level_idx ON order_risk (level, createdat DESC);

-- Holds an order that scored high, without losing it: it exists, and can be released.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS held_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS hold_reason varchar(200);
CREATE INDEX IF NOT EXISTS orders_held_idx ON orders (held_at) WHERE held_at IS NOT NULL;

-- Failed attempts are the strongest velocity signal, and they leave no order behind.
CREATE TABLE IF NOT EXISTS payment_attempts (
  attemptid  bigserial PRIMARY KEY,
  userid     integer REFERENCES users(userid) ON DELETE SET NULL,
  -- Never the card number: a hash of the fingerprint Stripe returns is enough to spot a
  -- card being tried across many accounts without storing anything sensitive.
  card_fingerprint varchar(64),
  amount     numeric(12,2),
  outcome    varchar(12) NOT NULL CHECK (outcome IN ('succeeded', 'failed')),
  ip_hash    varchar(64),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_attempts_user_idx ON payment_attempts (userid, createdat DESC);
CREATE INDEX IF NOT EXISTS payment_attempts_card_idx ON payment_attempts (card_fingerprint, createdat DESC);
CREATE INDEX IF NOT EXISTS payment_attempts_created_idx ON payment_attempts (createdat);
