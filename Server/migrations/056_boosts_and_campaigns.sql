-- Seller-sponsored placements and scheduled campaign banners.

CREATE TABLE IF NOT EXISTS boost_campaigns (
  campaignid serial PRIMARY KEY,
  seller_id  integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  productid  integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  daily_rate numeric(8,2) NOT NULL CHECK (daily_rate >= 1 AND daily_rate <= 4),
  starts_on  date NOT NULL DEFAULT CURRENT_DATE,
  ends_on    date NOT NULL,
  status     varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled','ended')),
  createdat  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS boost_campaigns_product_idx ON boost_campaigns (productid, status, ends_on);

CREATE TABLE IF NOT EXISTS boost_charges (
  chargeid  serial PRIMARY KEY,
  campaignid integer NOT NULL REFERENCES boost_campaigns(campaignid) ON DELETE CASCADE,
  seller_id integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  amount    numeric(12,2) NOT NULL CHECK (amount > 0),
  charged_on date NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (campaignid, charged_on)
);
CREATE INDEX IF NOT EXISTS boost_charges_seller_idx ON boost_charges (seller_id);

CREATE TABLE IF NOT EXISTS boost_events (
  eventid    serial PRIMARY KEY,
  campaignid integer NOT NULL REFERENCES boost_campaigns(campaignid) ON DELETE CASCADE,
  kind       varchar(12) NOT NULL CHECK (kind IN ('impression','click')),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS boost_events_campaign_idx ON boost_events (campaignid, kind);

CREATE TABLE IF NOT EXISTS campaign_banners (
  bannerid   serial PRIMARY KEY,
  title      varchar(120) NOT NULL,
  body       varchar(500),
  link_url   varchar(255),
  image_url  varchar(255),
  placement  varchar(40) NOT NULL DEFAULT 'home_top',
  starts_at  timestamptz NOT NULL DEFAULT now(),
  ends_at    timestamptz,
  priority   integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaign_banners_placement_idx ON campaign_banners (placement, active, priority DESC);
