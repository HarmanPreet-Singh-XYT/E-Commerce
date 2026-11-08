import './env';
import { Pool } from 'pg';
import { migrate } from '../scripts/migrate';

/** Refuses to run against anything that isn't obviously a test database, then brings it up to date. */
export default async function setup() {
  const name = process.env.DB_NAME as string;
  if (!/_test$/.test(name)) {
    throw new Error(`Refusing to run tests against "${name}". DB_NAME must end in "_test".`);
  }
  const pool = new Pool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT),
    user: process.env.DB_USER, password: process.env.DB_PASS, database: name,
  });
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }
}
