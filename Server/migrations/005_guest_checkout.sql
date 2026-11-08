-- A guest checkout creates an isolated, short-lived guest account (synthetic email,
-- unusable password) so the normal checkout pipeline works unchanged. The shopper's
-- real contact email is kept on the account and copied onto each order.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_contact_email varchar(128);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS contact_email varchar(128);
