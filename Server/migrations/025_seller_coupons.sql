-- A coupon created by a seller takes its percentage off that seller's items only, and the seller bears the cost.
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS seller_id integer REFERENCES sellers(seller_id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS coupons_seller_idx ON coupons (seller_id) WHERE seller_id IS NOT NULL;
