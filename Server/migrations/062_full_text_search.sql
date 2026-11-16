-- Real search: word-aware matching with stemming (tsvector) plus typo tolerance (trigram).
-- Before this, every search was `ILIKE '%term%'`, which cannot use an index and finds
-- nothing when a shopper mistypes a word.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- One stored vector per product, weighted so a title match beats a description match.
-- The explicit ::regconfig cast matters: the two-argument form is only immutable (and so
-- allowed in a generated column) when the configuration is a constant regconfig.
ALTER TABLE products ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce(tags, '')), 'B') ||
    setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS products_search_vector_idx ON products USING GIN (search_vector);

-- Trigram index for "did they mean this?" matching and for substring lookups that
-- the full-text index cannot answer (e.g. a word in the middle of a title).
CREATE INDEX IF NOT EXISTS products_title_trgm_idx ON products USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_tags_trgm_idx ON products USING GIN (tags gin_trgm_ops);
