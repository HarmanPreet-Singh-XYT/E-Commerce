-- Orders point at the address row they shipped to. Editing or deleting an address that an order
-- already used would silently change that order's destination, so such rows are retired instead
-- (kept for the order, hidden from the customer's address book).
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
