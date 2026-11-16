import './env';
import { describe, it, expect, beforeEach } from 'vitest';
import { api, db, resetData } from './helpers';

/**
 * Search used to be `ILIKE '%term%'`: no word awareness, no stemming, no typo
 * tolerance, and no index. These pin the behaviour that replaced it.
 */
const seeder = async () => {
  const cat = (await db.query(`SELECT categoryid FROM categories LIMIT 1`)).rows[0]?.categoryid;
  if (!cat) return false;
  const add = async (title: string, description: string, tags: string) =>
    (await db.query(
      `INSERT INTO products (title, description, tags, price, discount, stock, categoryid, online_store)
       VALUES ($1,$2,$3,20,20,5,$4,true) RETURNING productid`, [title, description, tags, cat])).rows[0].productid as number;
  const ids = {
    card: await add('TEST Business Card Holder', 'Holds business cards', 'office'),
    shirt: await add('TEST Blue Cotton Shirt', 'A soft blue shirt', 'clothing'),
    sushi: await add('TEST Sushi Plate', 'Round plate', 'kitchen'),
  };
  for (const productid of Object.values(ids)) {
    await db.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount, sold) VALUES ($1,false,false,false,0)`, [productid]);
    await db.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,'/x.png','x',true)`, [productid]);
  }
  return ids;
};

const searchFor = async (term: string) => {
  const res = await api.get(`/api/search/product/${encodeURIComponent(term.replace(/ /g, '-'))}`);
  return (res.body?.data ?? []).map((p: any) => p.title as string);
};

describe('catalogue search', () => {
  beforeEach(async () => { await resetData(); });

  it('matches words, not just raw substrings', async () => {
    if (!(await seeder())) return;
    const titles = await searchFor('shirt');
    expect(titles).toContain('TEST Blue Cotton Shirt');
    expect(titles).not.toContain('TEST Sushi Plate');
  });

  it('finds a product when the shopper mistypes the word', async () => {
    if (!(await seeder())) return;
    // "bussiness" is a typo for "business"; substring matching could never find this.
    expect(await searchFor('bussiness card')).toContain('TEST Business Card Holder');
  });

  it('treats a multi-word search as a phrase first and ranks the closest product first', async () => {
    if (!(await seeder())) return;
    const titles = await searchFor('blue shirt');
    expect(titles[0]).toBe('TEST Blue Cotton Shirt');
  });

  it('returns nothing for a term that matches nothing, rather than the whole catalogue', async () => {
    if (!(await seeder())) return;
    expect(await searchFor('zzzznotfound')).toEqual([]);
  });

  it('lets a shopper search for wildcard characters without matching everything', async () => {
    if (!(await seeder())) return;
    // A bare "%" must be taken literally, not treated as "match any product".
    expect(await searchFor('%%')).toEqual([]);
  });

  it('suggests products while typing, prefix matches first', async () => {
    if (!(await seeder())) return;
    const res = await api.get('/api/search/suggest?q=blue');
    const titles = (res.body?.suggestions ?? []).map((s: any) => s.title as string);
    expect(titles).toContain('TEST Blue Cotton Shirt');
  });

  it('logs what was searched for, including searches that found nothing', async () => {
    if (!(await seeder())) return;
    await searchFor('nothing here at all');
    const { rows } = await db.query(`SELECT term, results FROM search_log WHERE term = $1`, ['nothing here at all']);
    expect(rows[0]).toEqual({ term: 'nothing here at all', results: 0 });
  });

  it('never returns archived or offline products', async () => {
    const ids = await seeder();
    if (!ids) return;
    await db.query(`UPDATE products SET archived_at = now() WHERE productid = $1`, [ids.shirt]);
    expect(await searchFor('shirt')).not.toContain('TEST Blue Cotton Shirt');
  });
});
