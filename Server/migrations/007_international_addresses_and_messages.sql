-- ---------- International addresses & phone numbers ----------
-- The original columns only fit Indian addresses (6-digit PIN, 10-digit phone, 16-char state).
ALTER TABLE addresses ALTER COLUMN state TYPE varchar(64);
ALTER TABLE addresses ALTER COLUMN postalcode TYPE varchar(12);
ALTER TABLE addresses ALTER COLUMN contactnumber TYPE varchar(20);
ALTER TABLE users ALTER COLUMN mobile_number TYPE varchar(20);
ALTER TABLE contact_queries ALTER COLUMN number TYPE varchar(20);
ALTER TABLE contact_queries ALTER COLUMN method TYPE varchar(20);

-- ---------- Contact inbox ----------
ALTER TABLE contact_queries ADD COLUMN IF NOT EXISTS createdat timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE contact_queries ADD COLUMN IF NOT EXISTS handled_at timestamp;
-- The mail to support is best-effort; the message itself is always kept.
ALTER TABLE contact_queries ADD COLUMN IF NOT EXISTS mail_status varchar(10);
