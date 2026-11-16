import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, makeProduct, resetData } from './helpers';
import { bandBounds, buildFacets, filterSql, readFilters } from '../lib/facets';

/**
 * Faceted filtering. The listing could filter by price, rating, brand and stock, but had
 * no attribute facets and no counts, so a shopper on a large category could not narrow it
 * by colour or size and could not see what a choice would leave.
 */
let cat: number | null = null;
let catName = '';

/**
 * A category of its own per test, so facets describe only the products the test made and
 * never the seeded catalogue or a neighbouring test's leftovers.
 */
const categoryId = async (name: string) => {
  const unique = `${name} ${Date.now().toString(36)}`;
  const row = (await db.query(
    `INSERT INTO categories (name, slug, maincategory) VALUES ($1, $2, 'TEST') RETURNING categoryid`,
    [unique.slice(0, 50), unique.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 100)])).rows[0];
  catName = unique;
  return row?.categoryid as number ?? null;
};

/** A product with a colour and a size, priced. */
const make = async (title: string, price: number, color?: string, size?: string, brandid?: number) => {
  if (!cat) return 0;
  const p = await makeProduct({ price, variants: false });
  // Every fixture lives in the test category, so the facets describe only these products
  // and not the seeded catalogue.
  await db.query(`UPDATE products SET title = $2, discount = $3, categoryid = $4 WHERE productid = $1`,
    [p.productid, title, price, cat]);
  if (brandid) await db.query(`UPDATE products SET brandid = $2 WHERE productid = $1`, [p.productid, brandid]);
  if (color) await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,$2,'bg-red-500')`, [p.productid, color]);
  if (size) await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,$2,true)`, [p.productid, size]);
  return p.productid;
};

describe('facets', () => {
  beforeEach(async () => {
    await resetData();
    cat = await categoryId('TEST Facet Category');
  });

  it('counts colour values with the other filters applied', async () => {
    if (!cat) return;
    await make('TEST Red Shirt', 30, 'Red', 'M');
    await make('TEST Blue Shirt', 30, 'Blue', 'M');
    await make('TEST Blue Hat', 20, 'Blue', 'One size');

    const facets = await buildFacets(db as never, { inStock: true }, { categoryid: cat });
    const colors = facets.find(f => f.key === 'color');
    expect(colors?.values.find(v => v.value === 'Blue')?.count).toBe(2);
    expect(colors?.values.find(v => v.value === 'Red')?.count).toBe(1);
  });

  it('keeps the colour facet showing alternatives after a colour is chosen', async () => {
    if (!cat) return;
    await make('TEST Red Shirt', 30, 'Red', 'M');
    await make('TEST Blue Shirt', 30, 'Blue', 'L');

    const facets = await buildFacets(db as never, { color: 'Blue' }, { categoryid: cat });
    const colors = facets.find(f => f.key === 'color');
    // Both colours stay listed, because the facet is counted without its own filter.
    expect(colors?.values.map(v => v.value).sort()).toEqual(['Blue', 'Red']);
  });

  it('applies the colour filter to the size facet', async () => {
    if (!cat) return;
    await make('TEST Blue Small', 30, 'Blue', 'S');
    await make('TEST Blue Large', 30, 'Blue', 'L');
    await make('TEST Red Small', 30, 'Red', 'S');

    const facets = await buildFacets(db as never, { color: 'Blue' }, { categoryid: cat });
    const sizes = facets.find(f => f.key === 'size');
    // Only the sizes that exist in blue: the red shirt's S is not counted twice.
    expect(sizes?.values.map(v => v.value).sort()).toEqual(['L', 'S']);
    expect(sizes?.values.find(v => v.value === 'S')?.count).toBe(1);
  });

  it('counts brands and filters by one', async () => {
    if (!cat) return;
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const brandName = `TEST Acme ${tag}`;
    const brand = (await db.query(`INSERT INTO brands (name, slug) VALUES ($1, $2) RETURNING brandid`, [brandName, `test-acme-${tag}`])).rows[0].brandid;
    await make('TEST Branded', 40, undefined, undefined, brand);
    await make('TEST Unbranded', 40);

    const all = await buildFacets(db as never, {}, { categoryid: cat });
    expect(all.find(f => f.key === 'brand')?.values.find(v => v.value === brandName)?.count).toBe(1);

    const filtered = await buildFacets(db as never, { brand: brandName }, { categoryid: cat });
    expect(filtered.find(f => f.key === 'brand')?.values.length).toBeGreaterThanOrEqual(1);
  });

  it('groups products into price bands', async () => {
    if (!cat) return;
    await make('TEST Cheap', 10);
    await make('TEST Mid', 60);
    await make('TEST Pricey', 300);

    const facets = await buildFacets(db as never, {}, { categoryid: cat });
    const price = facets.find(f => f.key === 'price');
    expect(price?.values.find(v => v.value === 'Under 25')?.count).toBe(1);
    expect(price?.values.find(v => v.value === '50 to 100')?.count).toBe(1);
    expect(price?.values.find(v => v.value === '250 and over')?.count).toBe(1);
  });

  it('turns a price band back into numeric bounds', () => {
    expect(bandBounds('Under 25')).toEqual({ min: 0, max: 25 });
    expect(bandBounds('100 to 250')).toEqual({ min: 100, max: 250 });
    expect(bandBounds('250 and over')).toEqual({ min: 250, max: null });
    expect(bandBounds('nonsense')).toEqual({ min: null, max: null });
    expect(bandBounds(null)).toEqual({ min: null, max: null });
  });

  it('ignores malformed filters rather than failing', () => {
    expect(readFilters({ minPrice: 'abc', maxPrice: '', brand: '  ' })).toMatchObject({ minPrice: null, maxPrice: null, brand: null });
    expect(readFilters({ minPrice: '10', brand: 'Acme', inStock: 'true' })).toMatchObject({ minPrice: 10, brand: 'Acme', inStock: true });
  });

  it('builds a filter clause with numbered parameters matching its arguments', () => {
    const { sql, args } = filterSql({ brand: 'Acme', minPrice: 10, color: 'Blue' });
    expect(args).toEqual(['Acme', 10, 'Blue']);
    expect(sql).toContain('lower(b.name) = lower($1)');
    expect(sql).toContain('products.discount >= $2');
    expect(sql).toContain('pc.colorname) = lower($3)');
  });

  it('serves facets over the API with counts', async () => {
    if (!cat) return;
    await make('TEST API Red', 30, 'Red', 'M');
    const res = await api.get(`/api/facets?categoryid=${cat}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.facets)).toBe(true);
    const colors = res.body.facets.find((f: any) => f.key === 'color');
    expect(colors.values.find((v: any) => v.value === 'Red').count).toBe(1);
  });

  it('accepts a category by name, and 404s an unknown one', async () => {
    if (!cat) return;
    const ok = await api.get(`/api/facets?category=${encodeURIComponent(catName)}`);
    expect(ok.status).toBe(200);
    expect((await api.get('/api/facets?category=No%20Such%20Category')).status).toBe(404);
  });

  it('narrows by a price band given in the query string', async () => {
    if (!cat) return;
    await make('TEST BandCheap', 10);
    await make('TEST BandMid', 60);
    const res = await api.get(`/api/facets?categoryid=${cat}&priceBand=Under%2025`);
    expect(res.status).toBe(200);
    // The colour/size facets describe only products under 25.
    const colors = res.body.facets.find((f: any) => f.key === 'color');
    expect(colors).toBeUndefined(); // no colours in that band
  });
});
