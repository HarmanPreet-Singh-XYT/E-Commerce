-- Customer referrals and store credit. Balances are derived from the ledger, so they cannot drift.

ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code varchar(16) UNIQUE;

CREATE TABLE IF NOT EXISTS referrals (
  referralid       serial PRIMARY KEY,
  referrer_userid  integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  referred_userid  integer NOT NULL UNIQUE REFERENCES users(userid) ON DELETE CASCADE,
  code             varchar(16) NOT NULL,
  status           varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','rewarded','cancelled')),
  createdat        timestamptz NOT NULL DEFAULT now(),
  qualified_at     timestamptz
);
CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_userid, createdat DESC);

CREATE TABLE IF NOT EXISTS credit_transactions (
  creditid   serial PRIMARY KEY,
  userid     integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  amount     numeric(12,2) NOT NULL CHECK (amount <> 0),
  reason     varchar(40) NOT NULL,
  reference  varchar(80) NOT NULL,
  createdat  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (userid, reference)
);
CREATE INDEX IF NOT EXISTS credit_transactions_user_idx ON credit_transactions (userid, createdat DESC);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS credit_amount numeric(12,2) NOT NULL DEFAULT 0;
