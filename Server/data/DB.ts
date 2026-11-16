import { Pool, PoolClient } from 'pg';
import 'dotenv/config';

const client = new Pool({
  user: process.env.DB_USER || '',
  password: process.env.DB_PASS || '',
  host: process.env.DB_HOST || '',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || '',
  max: Number(process.env.DB_POOL_MAX) || 20,                       // maximum pool size
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 5000, // how long a request waits for a free connection
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 60000,    // no single query may run forever
});

// An idle pooled connection can die (DB restart, failover). Without a listener Node treats that as fatal.
client.on('error', err => console.error('[db]: idle client error', err.message));

const connectDB = async () => {
  const maxRetries = 10;
  const retryDelayMs = 3000;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await client.query('SELECT 1');
      console.log('Connected to the database');
      return;
    } catch (err: any) {
      console.error(`DB connection attempt ${attempt}/${maxRetries} failed:`, err.message);
      if (attempt === maxRetries) {
        console.error('Could not connect to database after max retries. Exiting.');
        process.exit(1);
      }
      await new Promise(res => setTimeout(res, retryDelayMs));
    }
  }
};

/** Runs fn inside a transaction on a dedicated connection; rolls back on any throw. */
const withTransaction = async <T>(fn: (conn: PoolClient) => Promise<T>): Promise<T> => {
  const conn = await client.connect();
  try {
    await conn.query('BEGIN');
    const out = await fn(conn);
    await conn.query('COMMIT');
    return out;
  } catch (err) {
    await conn.query('ROLLBACK');
    throw err;
  } finally {
    conn.release();
  }
};

export { client, connectDB, withTransaction };
