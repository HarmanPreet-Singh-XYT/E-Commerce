-- First-party traffic counts. No cookies: a daily visitor hash is enough for unique-visitor totals.

CREATE TABLE IF NOT EXISTS page_views (
  viewid       bigserial PRIMARY KEY,
  path         varchar(255) NOT NULL,
  visitor_hash varchar(64) NOT NULL,
  session_id   varchar(64),
  referrer     varchar(255),
  source       varchar(80),
  country      varchar(2),
  device       varchar(20),
  createdat    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS page_views_created_idx ON page_views (createdat);
CREATE INDEX IF NOT EXISTS page_views_source_idx ON page_views (source, createdat);
