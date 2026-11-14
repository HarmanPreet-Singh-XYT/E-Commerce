-- Newsletter double opt-in. Existing subscribers are treated as confirmed so nobody already on the list is dropped.

ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS status varchar(10) NOT NULL DEFAULT 'confirmed'
  CHECK (status IN ('pending', 'confirmed'));
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS confirm_token varchar(64);
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS token_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_confirm_token_key ON newsletter_subscribers (confirm_token)
  WHERE confirm_token IS NOT NULL;
