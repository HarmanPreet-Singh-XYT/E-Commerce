-- Vendor plans: monthly fee, commission, product/staff limits and a trial. Each seller has one subscription.

CREATE TABLE IF NOT EXISTS vendor_plans (
  planid serial PRIMARY KEY,
  name varchar(80) NOT NULL,
  monthly_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
  commission_percent numeric(5,2) NOT NULL DEFAULT 10 CHECK (commission_percent >= 0 AND commission_percent <= 100),
  product_limit integer CHECK (product_limit IS NULL OR product_limit >= 0),
  staff_limit integer CHECK (staff_limit IS NULL OR staff_limit >= 0),
  trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
  active boolean NOT NULL DEFAULT true,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vendor_plans_name_key ON vendor_plans (lower(name));

INSERT INTO vendor_plans (name, monthly_fee, commission_percent, product_limit, staff_limit, trial_days)
SELECT v.name, v.monthly_fee, v.commission_percent, v.product_limit, v.staff_limit, v.trial_days
FROM (VALUES
  ('Commission only', 0, 10, NULL::int, NULL::int, 0),
  ('Standard', 100, 10, 250, 3, 20),
  ('Max', 200, 5, 300, 5, 0)
) AS v(name, monthly_fee, commission_percent, product_limit, staff_limit, trial_days)
WHERE NOT EXISTS (SELECT 1 FROM vendor_plans);

CREATE TABLE IF NOT EXISTS seller_subscriptions (
  seller_id integer PRIMARY KEY REFERENCES sellers(seller_id) ON DELETE CASCADE,
  planid integer REFERENCES vendor_plans(planid) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('trial', 'active', 'past_due', 'cancelled')),
  started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends date,
  current_period_end date,
  updatedat timestamptz NOT NULL DEFAULT now()
);
