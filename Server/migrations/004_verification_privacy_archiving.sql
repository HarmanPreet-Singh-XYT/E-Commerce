-- ---------- Email verification ----------
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamp;
-- Only a hash of the emailed token is stored, so a database leak can't be used to verify accounts.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verify_hash varchar(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verify_expires timestamp;
-- Everyone who signed up before verification existed is treated as verified.
UPDATE users SET email_verified_at = COALESCE(createdat, CURRENT_TIMESTAMP) WHERE email_verified_at IS NULL;

-- ---------- Account deletion ----------
-- Orders must survive for accounting, so a deleted account is anonymised in place.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at timestamp;

-- ---------- Product archiving ----------
-- Archived products disappear from the store but keep their order history.
ALTER TABLE products ADD COLUMN IF NOT EXISTS archived_at timestamp;
CREATE INDEX IF NOT EXISTS products_active_idx ON products (productid) WHERE archived_at IS NULL;
