import 'dotenv/config';
import { Pool } from 'pg';

/** Usage: npm run make-admin -- user@example.com [--support | --revoke] */
const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error('Usage: npm run make-admin -- <email> [--support | --revoke]');
  process.exit(1);
}
const role = flag === '--revoke' ? 'customer' : flag === '--support' ? 'support' : 'admin';
const pool = new Pool({
  user: process.env.DB_USER, password: process.env.DB_PASS, host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10), database: process.env.DB_NAME,
});
pool.query('UPDATE users SET role = $2 WHERE email = $1 RETURNING userid', [email, role])
  .then(r => {
    if (!r.rowCount) { console.error(`No user with email ${email}`); process.exitCode = 1; }
    else console.log(`${email} is now ${role}`);
  })
  .catch(e => { console.error(e.message); process.exitCode = 1; })
  .finally(() => pool.end());
