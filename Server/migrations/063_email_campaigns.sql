-- Email campaigns: the store could collect newsletter subscribers but had no way to send
-- to them. A campaign is written once, sent in batches to a chosen audience, and every
-- recipient row records what happened so a send can be resumed or audited.

CREATE TABLE IF NOT EXISTS email_campaigns (
  campaignid   serial PRIMARY KEY,
  title        varchar(160) NOT NULL,
  subject      varchar(200) NOT NULL,
  body         text NOT NULL,
  -- Who it goes to: everyone still subscribed, or a narrower audience.
  audience     varchar(24) NOT NULL DEFAULT 'all'
               CHECK (audience IN ('all', 'customers', 'subscribers', 'promotional')),
  -- The same campaign can be sent more than once (a recurring offer) but never twice by accident.
  status       varchar(20) NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'sending', 'sent', 'cancelled')),
  sent_count   integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  matched_count integer NOT NULL DEFAULT 0,
  created_by   integer REFERENCES users(userid) ON DELETE SET NULL,
  createdat    timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
CREATE INDEX IF NOT EXISTS email_campaigns_status_idx ON email_campaigns (status, createdat DESC);

-- One row per intended recipient. The unique key is what makes a send resumable:
-- a batch claims rows with FOR UPDATE SKIP LOCKED and never sends the same row twice.
CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  recipientid  bigserial PRIMARY KEY,
  campaignid   integer NOT NULL REFERENCES email_campaigns(campaignid) ON DELETE CASCADE,
  email        varchar(128) NOT NULL,
  userid       integer REFERENCES users(userid) ON DELETE SET NULL,
  status       varchar(16) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error        varchar(500),
  sent_at      timestamptz,
  createdat    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaignid, email)
);
CREATE INDEX IF NOT EXISTS email_campaign_recipients_pending_idx
  ON email_campaign_recipients (campaignid) WHERE status = 'pending';
