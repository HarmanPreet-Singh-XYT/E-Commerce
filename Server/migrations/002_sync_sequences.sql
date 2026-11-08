-- The seed dump restores rows but leaves several sequences behind their
-- tables' max IDs, so the first INSERT after a restore collides with seed
-- data (e.g. coupons_pkey). Realign every owned sequence to its column.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT s.relname AS seq, t.relname AS tbl, a.attname AS col
    FROM pg_class s
    JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a','i')
    JOIN pg_class t ON t.oid = d.refobjid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
    JOIN pg_namespace n ON n.oid = s.relnamespace
    WHERE s.relkind = 'S' AND n.nspname = 'public'
  LOOP
    EXECUTE format(
      'SELECT setval(%L, GREATEST(COALESCE((SELECT MAX(%I) FROM %I), 0), 1), (SELECT COUNT(*) FROM %I) > 0)',
      r.seq, r.col, r.tbl, r.tbl);
  END LOOP;
END $$;
