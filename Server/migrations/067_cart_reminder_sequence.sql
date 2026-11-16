-- Abandoned-cart recovery as a sequence, not a single email.
--
-- `cart_reminders` records only "a reminder was sent for this cart state", so a shopper
-- got exactly one nudge. Competitors run a short cadence, and the later step usually
-- carries an incentive. Each step is now tracked separately, and a purchase stops the rest.

CREATE TABLE IF NOT EXISTS cart_reminder_steps (
  userid      integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  -- Which step of the sequence: 1 = first nudge, 2 = reminder, 3 = last chance.
  step        integer NOT NULL CHECK (step >= 1 AND step <= 10),
  -- The cart state this step was sent for, stored as a NAIVE timestamp to match
  -- cartitems.updatedat (also timestamp-without-time-zone). Mixing the two types makes
  -- Postgres apply the session's offset when subtracting them, which silently shifted
  -- every comparison by hours.
  cart_updated_at timestamp NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  coupon_code varchar(50),
  PRIMARY KEY (userid, step)
);
CREATE INDEX IF NOT EXISTS cart_reminder_steps_user_idx ON cart_reminder_steps (userid);

-- When a cart turned into an order, so the rest of its sequence stops.
ALTER TABLE cart_reminders ADD COLUMN IF NOT EXISTS converted_at timestamptz;

-- The steps live in the key/value `settings` table under 'cart_reminder_hours'
-- (a comma-separated list of hours, e.g. "1,24,72"). Absent, the defaults in
-- lib/cartRecovery apply: 1 hour, 24 hours, 72 hours.
