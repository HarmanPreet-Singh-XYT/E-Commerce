-- When a seller accepted the seller terms while applying. Sellers who applied before this stay NULL.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;
