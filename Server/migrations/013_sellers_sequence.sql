-- sellers.seller_id had no default, so the admin panel could not add a seller.
CREATE SEQUENCE IF NOT EXISTS sellers_seller_id_seq OWNED BY sellers.seller_id;
SELECT setval('sellers_seller_id_seq', COALESCE((SELECT MAX(seller_id) FROM sellers), 0) + 1, false);
ALTER TABLE sellers ALTER COLUMN seller_id SET DEFAULT nextval('sellers_seller_id_seq');
