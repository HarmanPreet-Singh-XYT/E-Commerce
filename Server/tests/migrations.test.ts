import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { migrate } from '../scripts/migrate';
import { db } from './helpers';

describe('migrations', () => {
  it('are idempotent: running again applies nothing', async () => {
    const pool = new Pool({
      host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER,
      password: process.env.DB_PASS, database: process.env.DB_NAME,
    });
    try {
      expect(await migrate(pool)).toEqual([]);
    } finally {
      await pool.end();
    }
  });

  it('record every file in schema_migrations', async () => {
    const { rows } = await db.query(`SELECT name FROM schema_migrations ORDER BY name`);
    expect(rows.map(r => r.name)).toEqual(expect.arrayContaining(['001_orders_lifecycle_and_integrity.sql', '002_sync_sequences.sql']));
  });

  it('enforce the database-level safety nets the app relies on', async () => {
    await expect(db.query(`INSERT INTO orders (userid, totalamount, orderstatus) VALUES (NULL, 1, 'Bogus')`)).rejects.toThrow(/orders_status_check/);
    await expect(db.query(`UPDATE products SET stock = -1 WHERE productid = (SELECT MIN(productid) FROM products)`)).rejects.toThrow(/products_stock_nonneg/);
  });
});
