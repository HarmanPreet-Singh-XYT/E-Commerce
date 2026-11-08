-- Store settings editable from the admin panel (override the environment defaults), and a way to
-- lock an account without deleting it.
CREATE TABLE IF NOT EXISTS settings (
  key        varchar(50) PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at timestamptz;
