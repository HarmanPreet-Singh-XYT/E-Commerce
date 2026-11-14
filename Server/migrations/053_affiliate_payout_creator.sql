-- A payout record must survive the admin who recorded it leaving.
ALTER TABLE affiliate_payouts DROP CONSTRAINT IF EXISTS affiliate_payouts_created_by_fkey;
ALTER TABLE affiliate_payouts ADD CONSTRAINT affiliate_payouts_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(userid) ON DELETE SET NULL;
