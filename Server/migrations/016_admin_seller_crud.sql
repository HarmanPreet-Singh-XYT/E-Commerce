-- Internal order notes (never shown to customers) and a "closed" state for sellers who leave.
ALTER TABLE order_status_history ADD COLUMN IF NOT EXISTS internal boolean NOT NULL DEFAULT false;
ALTER TABLE sellers DROP CONSTRAINT IF EXISTS sellers_status_check;
ALTER TABLE sellers ADD CONSTRAINT sellers_status_check CHECK (status IN ('pending','approved','rejected','suspended','closed'));
