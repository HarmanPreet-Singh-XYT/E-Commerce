-- A colour + size pairing can have its own selling price (a bigger size costs more). A pairing row may now hold a price,
-- a stock count, or both; NULL means "not set for this pairing".
ALTER TABLE product_variants ALTER COLUMN stock DROP NOT NULL;
ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS price numeric(10,2) CHECK (price IS NULL OR price >= 0);
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS product_variants_has_value;
ALTER TABLE product_variants ADD CONSTRAINT product_variants_has_value CHECK (stock IS NOT NULL OR price IS NOT NULL);
