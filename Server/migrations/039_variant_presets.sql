-- Reusable colour and size names for the product editor (a small library, not tied to any product).

CREATE TABLE IF NOT EXISTS variant_presets (
  presetid serial PRIMARY KEY,
  kind varchar(10) NOT NULL CHECK (kind IN ('color', 'size')),
  name varchar(50) NOT NULL,
  value varchar(100),
  createdat timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS variant_presets_kind_name_key ON variant_presets (kind, lower(name));
