-- Lets an admin hide a banner without deleting it. Existing banners stay visible.
ALTER TABLE banners ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
