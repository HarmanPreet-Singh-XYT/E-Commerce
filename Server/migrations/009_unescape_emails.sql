-- Emails used to be HTML-escaped by the validators before being stored, so an address like
-- o'brien@x.com sat in the table as o&#x27;brien@x.com and could not be matched on sign-in.
-- Restore the real characters. Rows that would collide with an existing address are left alone.
UPDATE users u SET email = replace(replace(replace(replace(replace(replace(replace(u.email,
    '&#x27;', ''''), '&#x2F;', '/'), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#96;', '`')
WHERE u.email ~ '&(amp|lt|gt|quot|#x27|#x2F|#96);'
  AND NOT EXISTS (
    SELECT 1 FROM users o WHERE o.userid <> u.userid AND o.email = replace(replace(replace(replace(replace(replace(replace(u.email,
      '&#x27;', ''''), '&#x2F;', '/'), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#96;', '`'));
