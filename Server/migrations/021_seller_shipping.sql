-- A seller can charge their own shipping instead of the store's standard rate. NULL = use the store's rate.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS shipping_rate numeric(8,2) CHECK (shipping_rate IS NULL OR shipping_rate >= 0);
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS free_shipping_over numeric(10,2) CHECK (free_shipping_over IS NULL OR free_shipping_over >= 0);
