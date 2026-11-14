-- A refund after a payout leaves the seller owing the store; record that as a negative adjustment.

ALTER TABLE seller_payouts DROP CONSTRAINT IF EXISTS seller_payouts_amount_check;
ALTER TABLE seller_payouts ADD CONSTRAINT seller_payouts_amount_check CHECK (amount <> 0);
