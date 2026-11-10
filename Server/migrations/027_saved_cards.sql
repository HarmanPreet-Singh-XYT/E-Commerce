-- The customer's record at Stripe, so a card they choose to save can be offered again at their next checkout.
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id varchar(64);
