-- Store staff: a support-role user plus a department, granular permissions and a POS flag.

CREATE TABLE IF NOT EXISTS staff_members (
  staffid serial PRIMARY KEY,
  userid integer NOT NULL UNIQUE REFERENCES users(userid) ON DELETE CASCADE,
  department varchar(60),
  permissions jsonb NOT NULL DEFAULT '{}',
  pos_access boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  createdat timestamptz NOT NULL DEFAULT now()
);
