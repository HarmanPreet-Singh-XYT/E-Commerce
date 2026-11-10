import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { placeCodOrder } from '../lib/orders';
import { parseCsv, csvCell } from '../lib/csv';

beforeEach(resetData);

const makeSeller = async (name = 'TEST Shop') => {
  const admin = await makeUser('admin');
  const user = await makeUser();
  const a = await api.post('/api/seller/apply', { accept_terms: true, company_name: name }, user.token);
  await api.post(`/api/admin/sellers/${a.body.seller_id}/status`, { status: 'approved' }, admin.token);
  return { admin, user, sellerId: a.body.seller_id as number };
};
const line = (p: { productid: number; colorid: number; sizeid: number }, quantity = 1) => ({ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity });

describe('csv parsing', () => {
  it('handles quotes, commas, doubled quotes and line breaks inside cells', () => {
    expect(parseCsv('a,b,c\r\n1,"x, y","say ""hi"""\n"two\nlines",,3\n\n')).toEqual([['a', 'b', 'c'], ['1', 'x, y', 'say "hi"'], ['two\nlines', '', '3']]);
    expect(parseCsv('﻿t,p\nA,1')).toEqual([['t', 'p'], ['A', '1']]);
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
  });
});

describe('duplicating a product', () => {
  it('makes a hidden copy with photos, colours and sizes but no stock, and only for its owner', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B');
    const p = await makeProduct({ sellerId: a.sellerId, stock: 9 });
    await db.query(`UPDATE productsizes SET stock = 4 WHERE sizeid = $1`, [p.sizeid]);
    expect((await api.post(`/api/seller/products/${p.productid}/duplicate`, {}, b.user.token)).status).toBe(404);
    const r = await api.post(`/api/seller/products/${p.productid}/duplicate`, {}, a.user.token);
    expect(r.status).toBe(201);
    const row = (await db.query(`SELECT title, stock, seller_id, archived_at, archive_reason, imgid FROM products WHERE productid = $1`, [r.body.productid])).rows[0];
    expect(row).toMatchObject({ stock: 0, seller_id: a.sellerId, archive_reason: 'seller' });
    expect(row.title).toMatch(/^Copy of TEST Product/);
    expect(row.archived_at).not.toBeNull();
    expect(row.imgid).not.toBeNull();
    expect((await db.query(`SELECT 1 FROM productimages WHERE productid = $1 AND isprimary`, [r.body.productid])).rowCount).toBe(1);
    expect((await db.query(`SELECT stock FROM productsizes WHERE productid = $1`, [r.body.productid])).rows).toEqual([{ stock: null }]);
    expect((await db.query(`SELECT 1 FROM productcolors WHERE productid = $1`, [r.body.productid])).rowCount).toBe(1);
    // the owner can put it on sale afterwards
    expect((await api.post(`/api/seller/products/${r.body.productid}/archive`, { archived: false }, a.user.token)).status).toBe(200);
  });
});

describe('importing products from CSV', () => {
  const cat = async () => (await db.query(`SELECT categoryid, name FROM categories ORDER BY categoryid LIMIT 1`)).rows[0];
  it('creates every row as the seller’s own product', async () => {
    const s = await makeSeller(); const c = await cat();
    const csv = `title,description,category,price,selling_price,stock,image_link,image_alt,tags\n` +
      `TEST Mug,"Blue, big",${c.name},12.50,9.99,30,https://example.com/mug.png,A mug,"mug,kitchen"\n` +
      `TEST Plate,,${c.categoryid},8,,5,https://example.com/plate.png,,\n`;
    const r = await api.post('/api/seller/products/import', { csv }, s.user.token);
    expect(r.status).toBe(201);
    expect(r.body.imported).toBe(2);
    const rows = (await db.query(`SELECT title, description, price, discount, stock, seller_id, tags FROM products WHERE productid = ANY($1) ORDER BY productid`, [r.body.productids])).rows;
    expect(rows[0]).toMatchObject({ title: 'TEST Mug', description: 'Blue, big', stock: 30, seller_id: s.sellerId, tags: 'mug,kitchen' });
    expect(Number(rows[0].discount)).toBe(9.99);
    expect(Number(rows[1].discount)).toBe(8); // no selling price: same as price
    expect(rows[1].description).toBe('TEST Plate'); // no description: the title
  });

  it('imports nothing at all when any row is wrong, and says which rows', async () => {
    const s = await makeSeller(); const c = await cat();
    const before = (await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n;
    const csv = `title,category,price,stock,image_link\nTEST Good,${c.name},5,1,https://example.com/a.png\nX,Nowhere,abc,-1,javascript:alert(1)\n`;
    const r = await api.post('/api/seller/products/import', { csv }, s.user.token);
    expect(r.status).toBe(400);
    expect(r.body.rows.every((x: any) => x.row === 3)).toBe(true);
    expect(r.body.rows.map((x: any) => x.error).join(' ')).toMatch(/Title.*Unknown category.*Price.*Stock.*image/s);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n).toBe(before);
  });

  it('checks the header, the size and who is asking', async () => {
    const s = await makeSeller(); const c = await cat(); const admin = await makeUser('admin'); const plain = await makeUser();
    expect((await api.post('/api/seller/products/import', { csv: 'title,price\nA,1' }, s.user.token)).body.error).toMatch(/Missing columns: category, stock, image_link/);
    expect((await api.post('/api/seller/products/import', { csv: 'title,category,price,stock,image_link' }, s.user.token)).status).toBe(400);
    expect((await api.post('/api/seller/products/import', { csv: '' }, s.user.token)).status).toBe(400);
    const many = 'title,category,price,stock,image_link\n' + Array.from({ length: 201 }, (_, i) => `TEST ${i},${c.name},1,1,https://example.com/a.png`).join('\n');
    expect((await api.post('/api/seller/products/import', { csv: many }, s.user.token)).status).toBe(400);
    expect((await api.post('/api/seller/products/import', { csv: many.split('\n').slice(0, 3).join('\n') }, plain.token)).status).toBe(404); // not a seller
    const ok = await api.post('/api/admin/products/import', { csv: `title,category,price,stock,image_link\nTEST Admin Item,${c.name},3,2,https://example.com/a.png` }, admin.token);
    expect(ok.status).toBe(201);
    expect((await db.query(`SELECT seller_id FROM products WHERE productid = $1`, [ok.body.productids[0]])).rows[0].seller_id).toBeNull();
  });

  it('accepts a CSV of several hundred KB', async () => {
    const s = await makeSeller(); const c = await cat();
    const big = 'title,description,category,price,stock,image_link\n' + `TEST Big,${'x'.repeat(9000)},${c.name},1,1,https://example.com/a.png\n`.repeat(20);
    expect(big.length).toBeGreaterThan(100_000);
    expect((await api.post('/api/seller/products/import', { csv: big }, s.user.token)).status).toBe(201);
  });
});

describe('sales report', () => {
  it('totals the range, leaves out cancelled items, and downloads as CSV', async () => {
    const s = await makeSeller(); const buyer = await makeUser();
    const a = await makeProduct({ sellerId: s.sellerId, price: 20 }); const b = await makeProduct({ sellerId: s.sellerId, price: 10 });
    const { orderid } = await placeCodOrder({ userid: buyer.userid, items: [line(a, 2), line(b, 1)] });
    await placeCodOrder({ userid: buyer.userid, items: [line(a, 1)] });
    await db.query(`UPDATE orderitems SET fulfilment_status = 'Cancelled' WHERE orderid = $1 AND productid = $2`, [orderid, b.productid]);
    const rep = await api.get('/api/seller/report', s.user.token);
    expect(rep.status).toBe(200);
    expect(rep.body.totals).toMatchObject({ orders: 2, units: 3 });
    expect(Number(rep.body.totals.gross)).toBe(60);
    expect(rep.body.byProduct).toHaveLength(1);
    expect(rep.body.byDay).toHaveLength(1);

    const csv = await api.get('/api/seller/report.csv', s.user.token);
    expect(csv.status).toBe(200);
    const lines = String(csv.text ?? '').trim().split(/\r?\n/);
    expect(lines[0]).toContain('your_earning');
    expect(lines).toHaveLength(3);

    const future = await api.get('/api/seller/report?from=2099-01-01&to=2099-01-31', s.user.token);
    expect(future.body.totals).toMatchObject({ orders: 0, units: 0 });
    expect((await api.get('/api/seller/report?from=2026-05-01&to=2026-01-01', s.user.token)).status).toBe(400);
    expect((await api.get('/api/seller/report?from=2020-01-01&to=2026-01-01', s.user.token)).status).toBe(400);
    expect((await api.get('/api/seller/report?from=nope', s.user.token)).status).toBe(400);
  });

  it('only ever shows the seller’s own sales', async () => {
    const a = await makeSeller('TEST A'); const b = await makeSeller('TEST B'); const buyer = await makeUser();
    const p = await makeProduct({ sellerId: a.sellerId });
    await placeCodOrder({ userid: buyer.userid, items: [line(p)] });
    expect((await api.get('/api/seller/report', b.user.token)).body.totals.orders).toBe(0);
    expect((await api.get('/api/seller/report', a.user.token)).body.totals.orders).toBe(1);
  });
});
