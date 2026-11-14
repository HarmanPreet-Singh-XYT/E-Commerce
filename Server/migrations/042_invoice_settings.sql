-- Store-wide invoice dressing shared by the online invoice, the 80mm POS receipt and the sticker.

CREATE TABLE IF NOT EXISTS invoice_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  header varchar(200),
  footer varchar(500),
  accent varchar(7) NOT NULL DEFAULT '#e8607c',
  show_tax_id boolean NOT NULL DEFAULT true,
  updatedat timestamptz NOT NULL DEFAULT now()
);
INSERT INTO invoice_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
