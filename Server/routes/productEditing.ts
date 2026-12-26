import express, { NextFunction, Request, Response } from 'express';
import { checkSchema, matchedData, validationResult } from '../lib/expressValidator';
import { client, withTransaction } from '../data/DB';
import { CheckoutError, toHttp } from '../lib/errors';
import { badRequest } from '../lib/http';
import { parseCsv } from '../lib/csv';
import { assertProductRoom, planForSeller, sellerProductCount } from '../lib/plans';
import { IMAGE_REF_MESSAGE, isImageRef, removeUploadIfOrphan } from '../lib/uploads';
import {
  adminArchive, adminProductCreate, adminProductUpdate, adminStockAdjust,
} from '../validators/adminValidation';

const fail = (res: Response, err: unknown) => { const { status, body } = toHttp(err); res.status(status).json(body); };
const bad = (res: Response) => res.status(400).json({ error: 'Validation error' });
const ok = (req: Request) => validationResult(req).isEmpty();
const id = (where: 'params' | 'body' = 'params') => ({ in: [where as 'params'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true as const });
const str = (min: number, max: number, opt = false) => ({ in: ['body' as const], ...(opt ? { optional: { options: { values: 'undefined' as const } } } : {}), isString: true as const, trim: true as const, isLength: { options: { min, max } } });
/** Optional stock count for a size or colour: a whole number, or null to stop tracking it separately. */
const variantStock = { in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000) }, errorMessage: 'Stock must be a whole number, or empty' };
const bool = (opt = true) => ({ in: ['body' as const], ...(opt ? { optional: true as const } : {}), isBoolean: true as const, toBoolean: true as const });

/**
 * Product create / edit / stock / archive / images / colours / sizes, shared by the admin panel and the seller
 * dashboard. With `sellerScoped` the caller must be an approved seller and can only touch their own products.
 */
export const productEditing = (sellerScoped: boolean) => {
const router = express.Router();

if (sellerScoped) {
  // Sellers act on rows they own. Anything else answers "not found" so ids can't be probed.
  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.method !== 'GET' && req.sellerStatus !== 'approved') return res.status(403).json({ error: 'Your seller account is not active, so products cannot be changed.' });
      if (req.body && typeof req.body === 'object') delete (req.body as Record<string, unknown>).sellerID; // sellers can't reassign products
      const m = req.path.match(/^\/(products|images|colors|sizes)\/(\d+)/);
      if (m) {
        const owner = {
          products: `SELECT 1 FROM products WHERE productid = $1 AND seller_id = $2`,
          images: `SELECT 1 FROM productimages i JOIN products p ON p.productid = i.productid WHERE i.imageid = $1 AND p.seller_id = $2`,
          colors: `SELECT 1 FROM productcolors c JOIN products p ON p.productid = c.productid WHERE c.colorid = $1 AND p.seller_id = $2`,
          sizes: `SELECT 1 FROM productsizes s JOIN products p ON p.productid = s.productid WHERE s.sizeid = $1 AND p.seller_id = $2`,
        }[m[1] as 'products'];
        if (!(await client.query(owner, [Number(m[2]), req.sellerId])).rowCount) return res.status(404).json({ error: 'Not found' });
      }
      next();
    } catch (err) { next(err); }
  });
}

// Creates a complete, sellable product in one transaction (nothing half-created on failure).
router.post('/products', adminProductCreate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const productid = await withTransaction(async conn => {
      // A seller's plan caps how many live products they can list.
      if (sellerScoped) await assertProductRoom(req.sellerId as number, conn);
      const cat = await conn.query(`SELECT 1 FROM categories WHERE categoryid = $1`, [d.categoryID]);
      if (!cat.rowCount) throw new CheckoutError('NOT_FOUND', 'Category not found');
      if (d.brandID && !(await conn.query(`SELECT 1 FROM brands WHERE brandid = $1`, [d.brandID])).rowCount) throw new CheckoutError('NOT_FOUND', 'Brand not found');
      const p = await conn.query(
        `INSERT INTO products (title, description, categoryid, price, discount, stock, tags, seller_id, brandid, return_window_days, final_sale, tax_class)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING productid`,
        [d.title, d.description, d.categoryID, d.price, d.discount, d.stock, d.tags ?? null, sellerScoped ? req.sellerId : null,
          d.brandID ?? null, d.returnWindowDays ?? null, d.finalSale ?? false, sellerScoped ? 'standard' : d.taxClass ?? 'standard']);
      const id: number = p.rows[0].productid;
      let first: number | null = null;
      for (const [i, img] of (d.images as { link: string; alt: string }[]).entries()) {
        const r = await conn.query(
          `INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,$2,$3,$4) RETURNING imageid`,
          [id, img.link, img.alt, i === 0]);
        if (i === 0) first = r.rows[0].imageid;
      }
      await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [id, String(first)]);
      await conn.query(
        `INSERT INTO productparams (productid, issale, isnew, isdiscount) VALUES ($1,$2,$3,$4)`,
        [id, d.isSale ?? false, d.isNew ?? true, Number(d.discount) < Number(d.price)]);
      await conn.query(`INSERT INTO inventory_levels (productid, locationid, stock) SELECT $1, locationid, $2 FROM locations WHERE is_default ON CONFLICT DO NOTHING`, [id, d.stock]);
      for (const [i, s] of ((d.specs ?? []) as { group?: string; label: string; value: string }[]).entries()) {
        await conn.query(
          `INSERT INTO product_specs (productid, group_name, label, value, sort_order) VALUES ($1,$2,$3,$4,$5)`,
          [id, (s.group ?? '').trim() || null, s.label.trim(), s.value.trim(), i]);
      }
      const colorIds: number[] = [];
      for (const c of (d.colors ?? []) as { name: string; class: string; stock?: number | null }[]) {
        colorIds.push((await conn.query(`INSERT INTO productcolors (productid, colorname, colorclass, stock) VALUES ($1,$2,$3,$4) RETURNING colorid`, [id, c.name, c.class, c.stock ?? null])).rows[0].colorid);
      }
      const sizeIds: number[] = [];
      for (const sz of (d.sizes ?? []) as { name: string; inStock?: boolean; stock?: number | null }[]) {
        sizeIds.push((await conn.query(`INSERT INTO productsizes (productid, sizename, instock, stock) VALUES ($1,$2,$3,$4) RETURNING sizeid`, [id, sz.name, sz.inStock ?? true, sz.stock ?? null])).rows[0].sizeid);
      }
      for (const v of (d.variants ?? []) as { color: number; size: number; stock?: number | null; price?: number | null }[]) {
        if ((v.stock ?? null) === null && (v.price ?? null) === null) continue;
        if (colorIds[v.color] === undefined || sizeIds[v.size] === undefined) throw new CheckoutError('INVALID', 'A colour and size count refers to an option that does not exist.');
        await conn.query(
          `INSERT INTO product_variants (productid, colorid, sizeid, stock, price) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (colorid, sizeid) DO UPDATE SET stock = EXCLUDED.stock, price = EXCLUDED.price`, [id, colorIds[v.color], sizeIds[v.size], v.stock ?? null, v.price ?? null]);
      }
      return id;
    });
    res.status(201).json({ productid });
  } catch (err) { fail(res, err); }
});


// A hidden copy of a product (photos, colours, sizes, price and text) to adjust and then restore. Stock counts start empty.
router.post('/products/:id/duplicate', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const pid = matchedData(req).id as number;
  try {
    const copy = await withTransaction(async conn => {
      if (sellerScoped) await assertProductRoom(req.sellerId as number, conn);
      const src = (await conn.query(`SELECT title, description, categoryid, price, discount, tags, seller_id, brandid, return_window_days, final_sale, tax_class FROM products WHERE productid = $1`, [pid])).rows[0];
      if (!src) throw new CheckoutError('NOT_FOUND', 'Product not found');
      const n = (await conn.query(
        `INSERT INTO products (title, description, categoryid, price, discount, stock, tags, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class)
         VALUES ($1,$2,$3,$4,$5,0,$6,$7,now(),$8,$9,$10,$11,$12) RETURNING productid`,
        [`Copy of ${src.title}`.slice(0, 255), src.description, src.categoryid, src.price, src.discount, src.tags, src.seller_id, sellerScoped ? 'seller' : 'admin',
          src.brandid, src.return_window_days, src.final_sale, src.tax_class])).rows[0].productid as number;
      let primary: number | null = null;
      for (const i of (await conn.query(`SELECT imglink, imgalt, isprimary FROM productimages WHERE productid = $1 ORDER BY imageid`, [pid])).rows) {
        const r = await conn.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,$2,$3,$4) RETURNING imageid`, [n, i.imglink, i.imgalt, i.isprimary]);
        if (i.isprimary) primary = r.rows[0].imageid;
      }
      if (primary) await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [n, String(primary)]);
      await conn.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount) VALUES ($1,false,true,$2)`, [n, Number(src.discount) < Number(src.price)]);
      await conn.query(`INSERT INTO productcolors (productid, colorname, colorclass) SELECT $1, colorname, colorclass FROM productcolors WHERE productid = $2 ORDER BY colorid`, [n, pid]);
      await conn.query(`INSERT INTO productsizes (productid, sizename, instock) SELECT $1, sizename, instock FROM productsizes WHERE productid = $2 ORDER BY sizeid`, [n, pid]);
      return n;
    });
    res.status(201).json({ productid: copy });
  } catch (err) { fail(res, err); }
});

// Many products at once from CSV text. All rows are checked first and nothing is created unless every row is fine.
const IMPORT_COLUMNS = ['title', 'description', 'category', 'price', 'selling_price', 'stock', 'image_link', 'image_alt', 'tags'];
router.post('/products/import', checkSchema({ csv: { in: ['body'], isString: true, isLength: { options: { min: 1, max: 1_000_000 } }, errorMessage: 'Paste or upload a CSV file (up to 1 MB)' } }), async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  try {
    const table = parseCsv(matchedData(req).csv as string);
    if (table.length < 2) return res.status(400).json({ error: 'The file needs a header row and at least one product.' });
    const head = table[0].map(h => h.trim().toLowerCase());
    const missing = ['title', 'category', 'price', 'stock', 'image_link'].filter(c => !head.includes(c));
    if (missing.length) return res.status(400).json({ error: `Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Columns are: ${IMPORT_COLUMNS.join(', ')}.` });
    if (table.length - 1 > 200) return res.status(400).json({ error: 'Import up to 200 products at a time.' });
    const cats = (await client.query(`SELECT categoryid, name FROM categories`)).rows;
    const errors: { row: number; error: string }[] = [];
    const items = table.slice(1).map((cells, idx) => {
      const get = (c: string) => (cells[head.indexOf(c)] ?? '').trim();
      const row = idx + 2, fail = (error: string) => { errors.push({ row, error }); };
      const title = get('title'), price = Number(get('price')), selling = get('selling_price') === '' ? price : Number(get('selling_price')), stock = Number(get('stock'));
      const catRaw = get('category');
      const cat = cats.find(c => String(c.categoryid) === catRaw || c.name.toLowerCase() === catRaw.toLowerCase());
      if (title.length < 2 || title.length > 255) fail('Title must be 2 to 255 characters.');
      if (get('description').length > 10_000) fail('Description is too long.');
      if (!cat) fail(`Unknown category "${catRaw}".`);
      if (!(price >= 0) || get('price') === '') fail('Price must be a number.');
      if (!(selling >= 0)) fail('Selling price must be a number.');
      if (selling > price) fail('Selling price is higher than the price.');
      if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000 || get('stock') === '') fail('Stock must be a whole number.');
      if (!isImageRef(get('image_link'))) fail(IMAGE_REF_MESSAGE + '.');
      if (get('tags').length > 255) fail('Tags are too long.');
      return { title, description: get('description') || title, categoryid: cat?.categoryid, price, selling, stock, link: get('image_link'), alt: (get('image_alt') || title).slice(0, 200), tags: get('tags') || null };
    });
    if (errors.length) return res.status(400).json({ error: `${errors.length} problem${errors.length > 1 ? 's' : ''} found. Nothing was imported.`, rows: errors.slice(0, 50) });
    if (sellerScoped) {
      const plan = await planForSeller(req.sellerId as number);
      if (plan.productLimit !== null) {
        const count = await sellerProductCount(req.sellerId as number);
        if (count + items.length > plan.productLimit) {
          return res.status(409).json({ error: `Your plan allows ${plan.productLimit} products; this import would add ${items.length} to ${count}.` });
        }
      }
    }
    const ids = await withTransaction(async conn => {
      const out: number[] = [];
      for (const it of items) {
        const pid = (await conn.query(
          `INSERT INTO products (title, description, categoryid, price, discount, stock, tags, seller_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING productid`,
          [it.title, it.description, it.categoryid, it.price, it.selling, it.stock, it.tags, sellerScoped ? req.sellerId : null])).rows[0].productid as number;
        const img = (await conn.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,$2,$3,true) RETURNING imageid`, [pid, it.link, it.alt])).rows[0].imageid;
        await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [pid, String(img)]);
        await conn.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount) VALUES ($1,false,true,$2)`, [pid, it.selling < it.price]);
        out.push(pid);
      }
      return out;
    });
    res.status(201).json({ imported: ids.length, productids: ids });
  } catch (err) { fail(res, err); }
});

// Archiving hides a product from the store without losing its order history; restoring brings it back.
router.post('/products/:id/archive', adminArchive, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    if (sellerScoped && !d.archived) {
      // A seller can bring back what they hid themselves, not what an admin took down.
      const why = (await client.query(`SELECT archive_reason FROM products WHERE productid = $1`, [d.id])).rows[0]?.archive_reason;
      if (why && why !== 'seller') return res.status(403).json({ error: 'This product was taken down by the store. Contact support to have it restored.' });
      // Restoring brings a product back on sale, so it must fit the plan's live-product limit.
      await assertProductRoom(req.sellerId as number);
    }
    const r = await client.query(
      `UPDATE products SET archived_at = ${d.archived ? 'COALESCE(archived_at, now())' : 'NULL'}, archive_reason = ${d.archived ? `COALESCE(archive_reason, '${sellerScoped ? 'seller' : 'admin'}')` : 'NULL'}
       WHERE productid = $1 RETURNING productid, archived_at`, [d.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});


router.patch('/products/:id', adminProductUpdate, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  const sets: string[] = [];
  const args: unknown[] = [d.id];
  for (const f of ['title', 'price', 'discount', 'stock'] as const) {
    if (d[f] !== undefined) { args.push(d[f]); sets.push(`${f} = $${args.length}`); }
  }
  if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE products SET ${sets.join(', ')} WHERE productid = $1 RETURNING productid, title, price, discount, stock`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    // The "% off" badge follows the prices, so it can't go stale after an edit.
    await client.query(`UPDATE productparams SET isdiscount = $2 WHERE productid = $1`, [d.id, Number(r.rows[0].discount) < Number(r.rows[0].price)]);
    if (d.stock !== undefined) {
      await client.query(`UPDATE inventory_levels il SET stock = $2 FROM locations l WHERE il.productid = $1 AND il.locationid = l.locationid AND l.is_default`, [d.id, r.rows[0].stock]);
    }
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});


// Relative stock change (receiving a delivery, shrinkage). Never goes below zero.
router.post('/products/:id/stock', adminStockAdjust, async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const d = matchedData(req);
  try {
    const r = await client.query(
      `UPDATE products SET stock = stock + $2 WHERE productid = $1 AND stock + $2 >= 0 RETURNING productid, stock`, [d.id, d.delta]);
    if (!r.rows[0]) {
      const exists = await client.query(`SELECT 1 FROM products WHERE productid = $1`, [d.id]);
      if (!exists.rowCount) return res.status(404).json({ error: 'Product not found' });
      throw new CheckoutError('OUT_OF_STOCK', 'Stock cannot go below zero');
    }
    await client.query(`UPDATE inventory_levels il SET stock = GREATEST(il.stock + $2, 0) FROM locations l WHERE il.productid = $1 AND il.locationid = l.locationid AND l.is_default`, [d.id, d.delta]);
    res.json({ product: r.rows[0] });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------- product editing
router.get('/products/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const pid = matchedData(req).id;
  try {
    const p = (await client.query(
      `SELECT p.productid, p.title, p.description, p.categoryid, p.price, p.discount, p.stock, p.tags, p.archived_at, p.seller_id, p.brandid, p.return_window_days, p.final_sale, p.tax_class,
              p.sku, p.barcode, p.cost_price, p.track_inventory, p.allow_backorder, p.weight_grams, p.length_mm, p.width_mm, p.height_mm,
              p.country_of_origin, p.hs_code, p.customs_description, p.online_store, p.pos_channel,
              p.preorder_enabled, to_char(p.preorder_release_date,'YYYY-MM-DD') AS preorder_release_date, p.preorder_deposit_percent, p.price_on_request, pp.isnew, pp.issale, pp.isdiscount
       FROM products p LEFT JOIN productparams pp ON pp.productid = p.productid WHERE p.productid = $1`, [pid])).rows[0];
    if (!p) return res.status(404).json({ error: 'Product not found' });
    const [images, colors, sizes] = await Promise.all([
      client.query(`SELECT imageid, imglink, imgalt, isprimary FROM productimages WHERE productid = $1 ORDER BY isprimary DESC, imageid`, [pid]),
      client.query(`SELECT colorid, colorname, colorclass, stock FROM productcolors WHERE productid = $1 ORDER BY colorid`, [pid]),
      client.query(`SELECT sizeid, sizename, instock, stock FROM productsizes WHERE productid = $1 ORDER BY sizeid`, [pid]),
    ]);
    const variants = (await client.query(`SELECT colorid, sizeid, stock, price FROM product_variants WHERE productid = $1`, [pid])).rows;
    const specs = (await client.query(`SELECT specid, group_name, label, value, sort_order FROM product_specs WHERE productid = $1 ORDER BY sort_order, specid`, [pid])).rows;
    res.json({ product: p, images: images.rows, colors: colors.rows, sizes: sizes.rows, variants, specs });
  } catch (err) { fail(res, err); }
});

/** Identifiers, cost, shipping/customs data and sales channels. Nullable text/counts clear when sent as null/blank. */
const nullableInt = (max: number) => ({ in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= max) }, errorMessage: 'Use a whole number, or leave it empty' });
router.patch('/products/:id/inventory', checkSchema({
  id: id(),
  sku: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 64) }, errorMessage: 'SKU can be up to 64 characters' },
  barcode: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 64) }, errorMessage: 'Barcode can be up to 64 characters' },
  costPrice: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 99_999_999) }, errorMessage: 'Cost must be a number, or empty' },
  trackInventory: bool(), allowBackorder: bool(), onlineStore: bool(), posChannel: bool(),
  preorderEnabled: bool(), priceOnRequest: bool(),
  preorderReleaseDate: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) }, errorMessage: 'Use a date, or leave it empty' },
  preorderDepositPercent: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 100) }, errorMessage: 'Deposit must be a whole number from 1 to 100' },
  weightGrams: nullableInt(1_000_000), lengthMm: nullableInt(100_000), widthMm: nullableInt(100_000), heightMm: nullableInt(100_000),
  countryOfOrigin: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 56) }, errorMessage: 'Country can be up to 56 characters' },
  hsCode: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 20) }, errorMessage: 'HS code can be up to 20 characters' },
  customsDescription: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (typeof v === 'string' && v.trim().length <= 500) }, errorMessage: 'Customs description can be up to 500 characters' },
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const pid = matchedData(req).id as number;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const sets: string[] = [];
  const args: unknown[] = [pid];
  const text = (field: string, column: string) => {
    if (b[field] === undefined) return;
    const raw = b[field] === null ? '' : String(b[field]).trim();
    args.push(raw || null); sets.push(`${column} = $${args.length}`);
  };
  const num = (field: string, column: string) => {
    if (b[field] === undefined) return;
    args.push(b[field] === null || b[field] === '' ? null : Number(b[field])); sets.push(`${column} = $${args.length}`);
  };
  const flag = (field: string, column: string) => {
    if (b[field] === undefined) return;
    args.push(Boolean(b[field])); sets.push(`${column} = $${args.length}`);
  };
  text('sku', 'sku'); text('barcode', 'barcode');
  num('costPrice', 'cost_price'); num('weightGrams', 'weight_grams'); num('lengthMm', 'length_mm'); num('widthMm', 'width_mm'); num('heightMm', 'height_mm');
  text('countryOfOrigin', 'country_of_origin'); text('hsCode', 'hs_code'); text('customsDescription', 'customs_description');
  flag('trackInventory', 'track_inventory'); flag('allowBackorder', 'allow_backorder'); flag('onlineStore', 'online_store'); flag('posChannel', 'pos_channel');
  flag('preorderEnabled', 'preorder_enabled'); flag('priceOnRequest', 'price_on_request');
  if (b.preorderReleaseDate !== undefined) { args.push(b.preorderReleaseDate || null); sets.push(`preorder_release_date = $${args.length}::date`); }
  if (b.preorderDepositPercent !== undefined) { args.push(b.preorderDepositPercent === null ? null : Number(b.preorderDepositPercent)); sets.push(`preorder_deposit_percent = $${args.length}`); }
  if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update' });
  try {
    const r = await client.query(`UPDATE products SET ${sets.join(', ')} WHERE productid = $1 RETURNING productid, sku, barcode, cost_price, track_inventory, allow_backorder, online_store, pos_channel`, args);
    if (!r.rows[0]) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: r.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'That SKU or barcode is already used by another product' });
    fail(res, err);
  }
});

// Replaces every specification row for a product in one go. The product page's Specifications tab reads these in order;
// groups with an empty name are shown together. Labels/values are plain text and escaped by the UI.
router.put('/products/:id/specs', checkSchema({
  id: id(),
  specs: { in: ['body'], isArray: { options: { max: 100 } }, errorMessage: 'Send a list of specifications' },
  'specs.*.group': { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 80 } } },
  'specs.*.label': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 120 } }, errorMessage: 'Each row needs a label' },
  'specs.*.value': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 1000 } }, errorMessage: 'Each row needs a value' },
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const pid = matchedData(req).id as number;
  const specs = Array.isArray(req.body?.specs) ? req.body.specs as { group?: string; label: string; value: string }[] : [];
  try {
    await withTransaction(async conn => {
      if (!(await conn.query(`SELECT 1 FROM products WHERE productid = $1`, [pid])).rowCount) throw new CheckoutError('NOT_FOUND', 'Product not found');
      await conn.query(`DELETE FROM product_specs WHERE productid = $1`, [pid]);
      for (const [i, s] of specs.entries()) {
        await conn.query(
          `INSERT INTO product_specs (productid, group_name, label, value, sort_order) VALUES ($1,$2,$3,$4,$5)`,
          [pid, (s.group ?? '').trim() || null, s.label.trim(), s.value.trim(), i]);
      }
    });
    res.json({ message: 'Saved', specs: specs.length });
  } catch (err) { fail(res, err); }
});

router.patch('/products/:id/details', checkSchema({
  id: id(), description: str(1, 10000, true), tags: { in: ['body'], optional: { options: { values: 'undefined' } }, isString: true, trim: true, isLength: { options: { max: 255 } } },
  categoryID: { ...id('body'), optional: true }, isNew: bool(), isSale: bool(), isDiscount: bool(),
  sellerID: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) > 0) } },
  brandID: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) > 0) } },
  returnWindowDays: { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 365) } },
  finalSale: bool(), taxClass: { in: ['body'], optional: true, isIn: { options: [['standard', 'reduced', 'zero', 'exempt']] } },
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    await withTransaction(async conn => {
      if (d.categoryID !== undefined && !(await conn.query(`SELECT 1 FROM categories WHERE categoryid = $1`, [d.categoryID])).rowCount) throw new CheckoutError('NOT_FOUND', 'Category not found');
      const sellerSent = req.body?.sellerID !== undefined;
      const sellerID = req.body?.sellerID === null ? null : Number(req.body?.sellerID);
      if (sellerSent && sellerID !== null && !(await conn.query(`SELECT 1 FROM sellers WHERE seller_id = $1`, [sellerID])).rowCount) throw new CheckoutError('NOT_FOUND', 'Seller not found');
      const brandSent = req.body?.brandID !== undefined;
      const brandID = req.body?.brandID === null ? null : Number(req.body?.brandID);
      if (brandSent && brandID !== null && !(await conn.query(`SELECT 1 FROM brands WHERE brandid = $1`, [brandID])).rowCount) throw new CheckoutError('NOT_FOUND', 'Brand not found');
      const windowSent = req.body?.returnWindowDays !== undefined;
      const windowDays = req.body?.returnWindowDays === null ? null : Number(req.body?.returnWindowDays);
      const r = await conn.query(
        `UPDATE products SET description = COALESCE($2, description), tags = COALESCE($3, tags), categoryid = COALESCE($4, categoryid),
                seller_id = CASE WHEN $5 THEN $6::int ELSE seller_id END,
                brandid = CASE WHEN $7 THEN $8::int ELSE brandid END,
                return_window_days = CASE WHEN $9 THEN $10::int ELSE return_window_days END,
                final_sale = COALESCE($11, final_sale),
                tax_class = COALESCE($12, tax_class)
         WHERE productid = $1 RETURNING productid`,
        [d.id, d.description ?? null, d.tags ?? null, d.categoryID ?? null, sellerSent, sellerSent ? sellerID : null,
          brandSent, brandSent ? brandID : null, windowSent, windowSent ? windowDays : null, d.finalSale ?? null, sellerScoped ? null : d.taxClass ?? null]);
      if (!r.rowCount) throw new CheckoutError('NOT_FOUND', 'Product not found');
      if (d.isNew !== undefined || d.isSale !== undefined || d.isDiscount !== undefined) {
        await conn.query(`UPDATE productparams SET isnew = COALESCE($2, isnew), issale = COALESCE($3, issale), isdiscount = COALESCE($4, isdiscount) WHERE productid = $1`, [d.id, d.isNew ?? null, d.isSale ?? null, d.isDiscount ?? null]);
      }
    });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});

// images: the first is the "primary" shown in listings; the last one can't be removed.
router.post('/products/:id/images', checkSchema({
  id: id(), link: { in: ['body'], custom: { options: isImageRef }, errorMessage: IMAGE_REF_MESSAGE },
  alt: str(1, 200), primary: bool(),
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    const out = await withTransaction(async conn => {
      if (!(await conn.query(`SELECT 1 FROM products WHERE productid = $1`, [d.id])).rowCount) throw new CheckoutError('NOT_FOUND', 'Product not found');
      const count = (await conn.query(`SELECT COUNT(*)::int AS n FROM productimages WHERE productid = $1`, [d.id])).rows[0].n;
      const makePrimary = d.primary || count === 0;
      if (makePrimary) await conn.query(`UPDATE productimages SET isprimary = false WHERE productid = $1`, [d.id]);
      const r = await conn.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,$2,$3,$4) RETURNING imageid`, [d.id, d.link, d.alt, makePrimary]);
      if (makePrimary) await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [d.id, String(r.rows[0].imageid)]);
      return r.rows[0].imageid;
    });
    res.status(201).json({ imageid: out });
  } catch (err) { fail(res, err); }
});

router.post('/images/:id/primary', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    await withTransaction(async conn => {
      const img = (await conn.query(`SELECT productid FROM productimages WHERE imageid = $1`, [matchedData(req).id])).rows[0];
      if (!img) throw new CheckoutError('NOT_FOUND', 'Image not found');
      await conn.query(`UPDATE productimages SET isprimary = (imageid = $2) WHERE productid = $1`, [img.productid, matchedData(req).id]);
      await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [img.productid, String(matchedData(req).id)]);
    });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});

router.delete('/images/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  let removed: string | undefined;
  try {
    await withTransaction(async conn => {
      const img = (await conn.query(`SELECT productid, isprimary, imglink FROM productimages WHERE imageid = $1 FOR UPDATE`, [matchedData(req).id])).rows[0];
      removed = img?.imglink;
      if (!img) throw new CheckoutError('NOT_FOUND', 'Image not found');
      const n = (await conn.query(`SELECT COUNT(*)::int AS n FROM productimages WHERE productid = $1`, [img.productid])).rows[0].n;
      if (n <= 1) throw new CheckoutError('INVALID_STATE', 'A product needs at least one image. Add another before removing this one.');
      await conn.query(`DELETE FROM productimages WHERE imageid = $1`, [matchedData(req).id]);
      if (img.isprimary) {
        const next = (await conn.query(`UPDATE productimages SET isprimary = true WHERE imageid = (SELECT MIN(imageid) FROM productimages WHERE productid = $1) RETURNING imageid`, [img.productid])).rows[0];
        await conn.query(`UPDATE products SET imgid = $2 WHERE productid = $1`, [img.productid, String(next.imageid)]);
      }
    });
    await removeUploadIfOrphan(removed);
    res.json({ message: 'Image removed' });
  } catch (err) { fail(res, err); }
});

// colours and sizes. Removing one that customers have in a cart or an order would corrupt that history, so it's refused.
const inUse = async (col: 'colorid' | 'sizeid', value: number): Promise<boolean> =>
  ((await client.query(`SELECT (EXISTS (SELECT 1 FROM orderitems WHERE ${col} = $1) OR EXISTS (SELECT 1 FROM cartitems WHERE ${col} = $1)) AS used`, [value])).rows[0].used);

router.post('/products/:id/colors', checkSchema({ id: id(), name: str(1, 50), class: str(1, 100), stock: variantStock }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    if (!(await client.query(`SELECT 1 FROM products WHERE productid = $1`, [d.id])).rowCount) return res.status(404).json({ error: 'Product not found' });
    res.status(201).json({ colorid: (await client.query(`INSERT INTO productcolors (productid, colorname, colorclass, stock) VALUES ($1,$2,$3,$4) RETURNING colorid`, [d.id, d.name, d.class, d.stock ?? null])).rows[0].colorid });
  } catch (err) { fail(res, err); }
});
router.patch('/colors/:id', checkSchema({ id: id(), name: str(1, 50, true), class: str(1, 100, true), stock: variantStock }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE productcolors SET colorname = COALESCE($2, colorname), colorclass = COALESCE($3, colorclass), stock = CASE WHEN $4 THEN $5::int ELSE stock END WHERE colorid = $1`, [d.id, d.name ?? null, d.class ?? null, 'stock' in req.body, d.stock ?? null]);
    if (!r.rowCount) return res.status(404).json({ error: 'Colour not found' });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});
router.delete('/colors/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    if (await inUse('colorid', matchedData(req).id)) return res.status(409).json({ error: 'This colour appears in carts or past orders, so it can’t be deleted.' });
    const r = await client.query(`DELETE FROM productcolors WHERE colorid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Colour not found' });
    res.json({ message: 'Colour removed' });
  } catch (err) { fail(res, err); }
});

router.post('/products/:id/sizes', checkSchema({ id: id(), name: str(1, 10), inStock: bool(), stock: variantStock }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    if (!(await client.query(`SELECT 1 FROM products WHERE productid = $1`, [d.id])).rowCount) return res.status(404).json({ error: 'Product not found' });
    res.status(201).json({ sizeid: (await client.query(`INSERT INTO productsizes (productid, sizename, instock, stock) VALUES ($1,$2,$3,$4) RETURNING sizeid`, [d.id, d.name, d.inStock ?? true, d.stock ?? null])).rows[0].sizeid });
  } catch (err) { fail(res, err); }
});
router.patch('/sizes/:id', checkSchema({ id: id(), name: str(1, 10, true), inStock: bool(), stock: variantStock }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE productsizes SET sizename = COALESCE($2, sizename), instock = COALESCE($3, instock), stock = CASE WHEN $4 THEN $5::int ELSE stock END WHERE sizeid = $1`, [d.id, d.name ?? null, d.inStock ?? null, 'stock' in req.body, d.stock ?? null]);
    if (!r.rowCount) return res.status(404).json({ error: 'Size not found' });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});
router.delete('/sizes/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  try {
    if (await inUse('sizeid', matchedData(req).id)) return res.status(409).json({ error: 'This size appears in carts or past orders, so it can’t be deleted. Mark it unavailable instead.' });
    const r = await client.query(`DELETE FROM productsizes WHERE sizeid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Size not found' });
    res.json({ message: 'Size removed' });
  } catch (err) { fail(res, err); }
});

// Stock and/or selling price for one colour + size pair. Send `stock` and/or `price`: a number sets it for this pairing,
// null clears it, leaving it out keeps what is there. A pairing with neither is removed.
const pairNumber = (max: number, whole: boolean) => ({ in: ['body' as const], optional: { options: { values: 'undefined' as const } }, custom: { options: (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max && (!whole || Number.isInteger(v))) } });
router.put('/products/:id/variants', checkSchema({
  id: id(), colorid: { in: ['body'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
  sizeid: { in: ['body'], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
  stock: { ...pairNumber(1_000_000, true), errorMessage: 'Stock must be a whole number, or empty' },
  price: { ...pairNumber(999_999.99, false), errorMessage: 'Price must be a number, or empty' },
}), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  if (!('stock' in req.body) && !('price' in req.body)) return res.status(400).json({ error: 'Send a stock count, a price, or both.' });
  try {
    const ok = (await client.query(
      `SELECT (EXISTS (SELECT 1 FROM productcolors WHERE colorid = $2 AND productid = $1) AND EXISTS (SELECT 1 FROM productsizes WHERE sizeid = $3 AND productid = $1)) AS ok`, [d.id, d.colorid, d.sizeid])).rows[0].ok;
    if (!ok) return res.status(404).json({ error: 'That colour and size do not belong to this product' });
    const cur = (await client.query(`SELECT stock, price FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [d.colorid, d.sizeid])).rows[0];
    const stock = 'stock' in req.body ? d.stock : cur?.stock ?? null;
    const price = 'price' in req.body ? d.price : cur?.price ?? null;
    if (stock === null && price === null) await client.query(`DELETE FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [d.colorid, d.sizeid]);
    else await client.query(
      `INSERT INTO product_variants (productid, colorid, sizeid, stock, price) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (colorid, sizeid) DO UPDATE SET stock = EXCLUDED.stock, price = EXCLUDED.price`, [d.id, d.colorid, d.sizeid, stock, price]);
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});

// -------------------------------------------------------------------- contact inbox
router.get('/messages', checkSchema({
  status: { in: ['query'], optional: true, isIn: { options: [['open', 'handled']] } },
  page: { in: ['query'], optional: true, isInt: { options: { min: 1 } }, toInt: true },
}), async (req: Request, res: Response) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Validation error' });
  const { status, page = 1 } = matchedData(req);
  const where = status === 'open' ? 'WHERE handled_at IS NULL' : status === 'handled' ? 'WHERE handled_at IS NOT NULL' : '';
  try {
    const total = (await client.query(`SELECT COUNT(*)::int AS n FROM contact_queries ${where}`)).rows[0].n;
    const rows = (await client.query(
      `SELECT queryid, name, email, number AS phone, method, message, createdat, handled_at, mail_status FROM contact_queries ${where}
       ORDER BY handled_at IS NOT NULL, createdat DESC LIMIT 25 OFFSET ${(page - 1) * 25}`)).rows;
    const open = (await client.query(`SELECT COUNT(*)::int AS n FROM contact_queries WHERE handled_at IS NULL`)).rows[0].n;
    res.json({ page, limit: 25, total, open, messages: rows });
  } catch (err) { fail(res, err); }
});
router.patch('/messages/:id', checkSchema({ id: id(), handled: { in: ['body'], isBoolean: true, toBoolean: true } }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  try {
    const r = await client.query(`UPDATE contact_queries SET handled_at = ${matchedData(req).handled ? 'COALESCE(handled_at, now())' : 'NULL'} WHERE queryid = $1`, [matchedData(req).id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Message not found' });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});


// Removing a product for good is only possible while it has no order history; otherwise hide it (archive) instead.
router.delete('/products/:id', checkSchema({ id: id() }), async (req: Request, res: Response) => {
  if (!ok(req)) return bad(res);
  const pid = matchedData(req).id;
  let files: string[] = [];
  try {
    await withTransaction(async conn => {
      if (!(await conn.query(`SELECT 1 FROM products WHERE productid = $1 FOR UPDATE`, [pid])).rowCount) throw new CheckoutError('NOT_FOUND', 'Product not found');
      if ((await conn.query(`SELECT 1 FROM orderitems WHERE productid = $1 LIMIT 1`, [pid])).rowCount) {
        throw new CheckoutError('INVALID_STATE', 'This product has been ordered, so it must stay on record. Hide it instead.');
      }
      files = (await conn.query(`SELECT imglink FROM productimages WHERE productid = $1`, [pid])).rows.map(r => r.imglink);
      for (const t of ['cartitems', 'wishlistitems', 'reviews', 'deals', 'productcolors', 'productsizes', 'productimages', 'productparams']) {
        await conn.query(`DELETE FROM ${t} WHERE productid = $1`, [pid]);
      }
      await conn.query(`DELETE FROM products WHERE productid = $1`, [pid]);
    });
    for (const f of files) await removeUploadIfOrphan(f);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.patch('/images/:id', checkSchema({ id: id(), alt: str(1, 200) }), async (req: Request, res: Response) => {
  const v = validationResult(req);
  if (!v.isEmpty()) return badRequest(res, v);
  const d = matchedData(req);
  try {
    const r = await client.query(`UPDATE productimages SET imgalt = $2 WHERE imageid = $1 RETURNING imageid`, [d.id, d.alt]);
    if (!r.rowCount) return res.status(404).json({ error: 'Image not found' });
    res.json({ message: 'Saved' });
  } catch (err) { fail(res, err); }
});

return router;
};
