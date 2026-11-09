-- Sellers cancelling their own lines, Stripe Connect payouts, and sellers' say on returns.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS stripe_account_id varchar(64);
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS stripe_ready boolean NOT NULL DEFAULT false;
-- Money refunded because individual lines were cancelled, kept apart from refunds of the whole order
-- so cancelling one seller's line does not shrink another seller's earnings.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS item_refunded numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orderitems ADD COLUMN IF NOT EXISTS cancel_reason varchar(200);
CREATE TABLE IF NOT EXISTS return_seller_notes (
  returnid  integer NOT NULL REFERENCES return_requests(returnid) ON DELETE CASCADE,
  seller_id integer NOT NULL REFERENCES sellers(seller_id),
  decision  varchar(10) NOT NULL CHECK (decision IN ('Agree','Disagree')),
  note      text,
  createdat timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (returnid, seller_id)
);
