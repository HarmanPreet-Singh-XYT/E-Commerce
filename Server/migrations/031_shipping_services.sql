-- Delivery service tiers per country. The single-rate shipping_rates table stays as the fallback for countries
-- with no services configured, so existing stores keep behaving exactly as before.

CREATE TABLE IF NOT EXISTS shipping_services (
  serviceid serial PRIMARY KEY,
  country varchar(56) NOT NULL,
  name varchar(60) NOT NULL,
  rate numeric(10,2) NOT NULL CHECK (rate >= 0),
  min_days integer NOT NULL DEFAULT 1 CHECK (min_days >= 0),
  max_days integer NOT NULL DEFAULT 1 CHECK (max_days >= min_days),
  free_over numeric(10,2) CHECK (free_over IS NULL OR free_over >= 0),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_services_country_idx ON shipping_services (lower(country), sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS shipping_services_country_name_key ON shipping_services (lower(country), lower(name));

-- The service a card checkout chose, carried through the PaymentIntent snapshot so the order built from it keeps the choice.
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS shipping_service_id integer;

-- Seed the default United States zone once, only when no services exist at all.
INSERT INTO shipping_services (country, name, rate, min_days, max_days, free_over, sort_order)
SELECT v.country, v.name, v.rate, v.min_days, v.max_days, v.free_over, v.sort_order
FROM (VALUES
  ('US', 'Economy', 5.99, 5, 8, NULL::numeric, 0),
  ('US', 'Standard', 9.99, 3, 5, 75::numeric, 1),
  ('US', 'Express', 25.99, 1, 2, NULL::numeric, 2)
) AS v(country, name, rate, min_days, max_days, free_over, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM shipping_services);
