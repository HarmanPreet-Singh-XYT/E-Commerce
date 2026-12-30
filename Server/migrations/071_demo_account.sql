-- The public demo account (DEMO_MODE=true): it can look around the admin area but its changes are never applied.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
