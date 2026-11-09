-- Stock for one colour + size combination (for example "red, size M"). A combination without a row is not counted
-- separately: only the product, size and colour counts apply to it.
CREATE TABLE IF NOT EXISTS product_variants (
  variantid serial PRIMARY KEY,
  productid integer NOT NULL REFERENCES products(productid) ON DELETE CASCADE,
  colorid integer NOT NULL REFERENCES productcolors(colorid) ON DELETE CASCADE,
  sizeid integer NOT NULL REFERENCES productsizes(sizeid) ON DELETE CASCADE,
  stock integer NOT NULL CHECK (stock >= 0),
  UNIQUE (colorid, sizeid)
);
CREATE INDEX IF NOT EXISTS product_variants_product_idx ON product_variants (productid);
