-- Shows the shop owner who on their team did what, and when they were last around.

ALTER TABLE seller_staff ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

CREATE TABLE IF NOT EXISTS seller_activity (
  activityid serial PRIMARY KEY,
  seller_id  integer NOT NULL REFERENCES sellers(seller_id) ON DELETE CASCADE,
  staffid    integer NOT NULL REFERENCES seller_staff(staffid) ON DELETE CASCADE,
  userid     integer NOT NULL REFERENCES users(userid) ON DELETE CASCADE,
  action     varchar(60) NOT NULL,
  detail     varchar(255),
  createdat  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_activity_seller_idx ON seller_activity (seller_id, createdat DESC);
CREATE INDEX IF NOT EXISTS seller_activity_staff_idx ON seller_activity (staffid, createdat DESC);
