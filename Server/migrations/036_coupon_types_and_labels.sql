-- Coupons can now take a fixed amount off (not only a percentage), carry a label for the storefront, and be
-- explicitly free-shipping. The old `free_shipping` boolean is kept in step for older code paths.

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discounttype varchar(20) NOT NULL DEFAULT 'percentage'
  CHECK (discounttype IN ('percentage', 'fixed', 'free_shipping'));
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discountamount numeric(12,2) CHECK (discountamount IS NULL OR discountamount >= 0);
ALTER TABLE coupons ADD COLUMN IF NOT EXISTS label varchar(40);

UPDATE coupons SET discounttype = 'free_shipping' WHERE free_shipping AND discounttype = 'percentage';
