-- Audit follow-ups.
--
-- Webhook signing needs the plaintext secret at delivery time (the receiver only has
-- the secret shown once at creation), so keep it alongside the hash.
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS secret varchar(200);

-- The stock actually taken for each order line (backorder/preorder sales can take less
-- than the quantity), so a cancellation or edit puts back exactly what left the shelf.
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS stock_taken jsonb;

-- Pre-order balance payments are recorded apart from the deposit payment so a refund
-- can return both charges without inventing a second payments row.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_paid_amount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS balance_refunded_amount numeric(12,2) NOT NULL DEFAULT 0;
