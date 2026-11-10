-- Customers can see prices and pay by card in their own currency. The store keeps one base currency (CURRENCY): prices,
-- seller earnings and payouts stay in it. `rate` is how many units of this currency one unit of the base is worth.
-- Rates below are rough starting points and every currency except the base starts switched OFF: an admin reviews the
-- rate and enables the ones they want (Admin > Currencies).
CREATE TABLE IF NOT EXISTS currencies (
  code char(3) PRIMARY KEY,
  name varchar(60) NOT NULL,
  rate numeric(18,8) NOT NULL CHECK (rate > 0),
  decimals smallint NOT NULL DEFAULT 2 CHECK (decimals IN (0, 2)),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  source varchar(10) NOT NULL DEFAULT 'manual'
);
INSERT INTO currencies (code, name, rate, decimals) VALUES
  ('USD', 'US dollar', 1, 2), ('EUR', 'Euro', 0.92, 2), ('GBP', 'British pound', 0.79, 2), ('CAD', 'Canadian dollar', 1.36, 2),
  ('AUD', 'Australian dollar', 1.52, 2), ('NZD', 'New Zealand dollar', 1.65, 2), ('JPY', 'Japanese yen', 150, 0), ('INR', 'Indian rupee', 83, 2),
  ('CHF', 'Swiss franc', 0.88, 2), ('SEK', 'Swedish krona', 10.5, 2), ('NOK', 'Norwegian krone', 10.7, 2), ('DKK', 'Danish krone', 6.9, 2),
  ('SGD', 'Singapore dollar', 1.34, 2), ('HKD', 'Hong Kong dollar', 7.8, 2), ('MXN', 'Mexican peso', 17, 2), ('BRL', 'Brazilian real', 5, 2),
  ('ZAR', 'South African rand', 18.5, 2), ('AED', 'UAE dirham', 3.67, 2), ('PLN', 'Polish zloty', 4, 2)
ON CONFLICT (code) DO NOTHING;

-- What was charged, in the customer's currency, and the rate used (refunds are worked out from these).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS currency char(3);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS charge_minor bigint;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_charge_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS currency char(3);
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS fx_rate numeric(18,8);
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS charge_minor bigint;
