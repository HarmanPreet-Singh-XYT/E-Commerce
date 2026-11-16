-- Tax as data, not two environment variables.
--
-- Before this, tax was TAX_RATE_PERCENT / TAX_RATE_REDUCED_PERCENT applied to every
-- order regardless of destination, and computePricing never even saw the address. That
-- is only correct for a store selling to one tax jurisdiction. A rate now belongs to a
-- destination (country, optionally a state/region) and a product tax class, with an
-- effective date so a rate change never rewrites what was charged in the past.

CREATE TABLE IF NOT EXISTS tax_rates (
  taxrateid    serial PRIMARY KEY,
  -- ISO 3166-1 alpha-2, upper case. '*' is the fallback used when no rate matches the destination.
  country      varchar(2) NOT NULL,
  -- Null means "the whole country". A region matches a free-text state/province, case- and space-insensitively.
  region       varchar(64),
  tax_class    varchar(10) NOT NULL DEFAULT 'standard' CHECK (tax_class IN ('standard', 'reduced', 'zero', 'exempt')),
  rate_percent numeric(6,3) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  -- What the rate is called on an invoice ("VAT", "GST", "Sales tax"), so documents read correctly.
  label        varchar(40) NOT NULL DEFAULT 'Tax',
  effective_from date,
  active       boolean NOT NULL DEFAULT true,
  createdat    timestamptz NOT NULL DEFAULT now(),
  updatedat    timestamptz NOT NULL DEFAULT now()
);

-- One live rate per destination + class. A region-specific row and a country-wide row
-- can both exist: the region one wins at lookup time.
CREATE UNIQUE INDEX IF NOT EXISTS tax_rates_key
  ON tax_rates (country, COALESCE(lower(btrim(region)), ''), tax_class)
  WHERE active;
CREATE INDEX IF NOT EXISTS tax_rates_lookup_idx ON tax_rates (country, tax_class) WHERE active;

-- The tax actually charged, split by rate, is kept on the order. An invoice has to show
-- a per-rate breakdown (EU VAT rules require it), and it must survive a later rate change.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_breakdown jsonb;

-- The destination the rate was resolved for, so a support question ("why was VAT 20%?")
-- can be answered from the order alone.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_country varchar(2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_region varchar(64);

-- Customers who are exempt (a reseller, a charity) charge no tax. Kept on the account so
-- it applies to every order without a per-order flag.
ALTER TABLE users ADD COLUMN IF NOT EXISTS tax_exempt boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tax_id varchar(40);

-- Zero-rated and exempt are always zero, wherever the sale happens. Nothing else is
-- seeded: when no row matches a destination, pricing falls back to the existing
-- TAX_RATE_PERCENT / TAX_RATE_REDUCED_PERCENT settings, so a live single-jurisdiction
-- store keeps charging exactly what it charged before until an admin adds real rates.
INSERT INTO tax_rates (country, region, tax_class, rate_percent, label)
SELECT x.c, NULL, x.k, 0, 'Tax' FROM (VALUES ('*','zero'), ('*','exempt')) AS x(c, k)
ON CONFLICT DO NOTHING;
