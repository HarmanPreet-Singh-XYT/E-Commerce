import 'dotenv/config';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

/**
 * Minimal forward-only migration runner.
 * Applies migrations/*.sql in filename order, each in its own transaction,
 * and records them in schema_migrations so reruns are no-ops.
 */
export async function migrate(pool: Pool, dir = join(__dirname, '..', 'migrations')): Promise<string[]> {
  // One instance migrates at a time; the others wait, then find nothing left to do.
  const lock = await pool.connect();
  try {
    await lock.query('SELECT pg_advisory_lock(727401)');
    return await migrateLocked(pool, dir);
  } finally {
    await lock.query('SELECT pg_advisory_unlock(727401)').catch(() => {});
    lock.release();
  }
}

async function migrateLocked(pool: Pool, dir: string): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
  const applied: string[] = [];
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    const conn = await pool.connect();
    try {
      await conn.query('BEGIN');
      await conn.query(readFileSync(join(dir, file), 'utf8'));
      await conn.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
      await conn.query('COMMIT');
      applied.push(file);
    } catch (err) {
      await conn.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    } finally {
      conn.release();
    }
  }
  return applied;
}

if (require.main === module) {
  const pool = new Pool({
    user: process.env.DB_USER, password: process.env.DB_PASS, host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10), database: process.env.DB_NAME,
  });
  migrate(pool)
    .then(a => console.log(a.length ? `Applied: ${a.join(', ')}` : 'Database is up to date'))
    .catch(e => { console.error(e.message); process.exitCode = 1; })
    .finally(() => pool.end());
}
