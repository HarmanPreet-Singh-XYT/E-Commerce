-- Links a seller's plan to the Stripe subscription that bills it.

ALTER TABLE seller_subscriptions ADD COLUMN IF NOT EXISTS stripe_subscription_id varchar(255);
ALTER TABLE seller_subscriptions ADD COLUMN IF NOT EXISTS stripe_customer_id varchar(255);
ALTER TABLE seller_subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS seller_subscriptions_stripe_idx ON seller_subscriptions (stripe_subscription_id);
