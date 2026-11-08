-- A gift card pays part (or all) of an order. The amount taken is recorded on the order so it can be
-- put back exactly once if the order is cancelled, fails, or is refunded.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_card_id integer REFERENCES giftcards(cardid);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_card_amount numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_restored boolean NOT NULL DEFAULT false;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS gift_code varchar(100);
ALTER TABLE giftcards DROP CONSTRAINT IF EXISTS giftcards_balance_nonneg;
ALTER TABLE giftcards ADD CONSTRAINT giftcards_balance_nonneg CHECK (balance >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS giftcards_code_uniq ON giftcards (upper(cardcode));
