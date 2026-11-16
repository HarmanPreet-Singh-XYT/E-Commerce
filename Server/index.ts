import 'dotenv/config';
import { createApp } from './app';
import { connectDB } from './data/DB';
import { drainEmails } from './lib/mailer';
import { runHousekeepingLocked } from './lib/housekeeping';
import { migrate } from './scripts/migrate';
import { loadSettings } from './lib/config';
import { getStorage } from './lib/storage';
import { uploadsDisabled } from './lib/uploads';
import { client } from './data/DB';
import { runPreflight } from './lib/preflight';
import { ensureBaseCurrency } from './lib/currency';
import { redisDescribe, closeRedis } from './lib/redis';

const port = process.env.PORT || 3500;

process.on('unhandledRejection', reason => console.error('[process]: unhandled rejection', reason));
process.on('uncaughtException', err => { console.error('[process]: uncaught exception', err); process.exit(1); });

const startServer = async () => {
  if (!runPreflight()) process.exit(1);
  await connectDB();
  if (process.env.AUTO_MIGRATE !== 'false') {
    const applied = await migrate(client);
    if (applied.length) console.log(`[db]: applied migrations: ${applied.join(', ')}`);
  }
  const storage = getStorage();
  if (uploadsDisabled()) console.log('[uploads]: uploads are DISABLED (DISABLE_UPLOADS): images can only be added as pasted links');
  else await storage.check().then(
    () => console.log(`[uploads]: images are stored in ${storage.describe()}`),
    err => console.error(`[uploads]: WARNING cannot use ${storage.describe()}: ${(err as Error).message}. Image uploads will fail until this is fixed.`),
  );
  console.log(`[limits]: counting in ${redisDescribe()}`);
  await ensureBaseCurrency();
  await loadSettings();
  // Other instances may save settings too; pick those up without a restart.
  setInterval(() => { loadSettings().catch(err => console.error('settings refresh failed', err)); }, 60_000).unref();
  const server = createApp().listen(port, () => {
    console.log(`[server]: Server is running at Port ${port}`);
  });
  // Hourly: prune stale rows and send abandoned-cart reminders. Not in test runs.
  const timer = setInterval(() => { void runHousekeepingLocked(); }, 60 * 60 * 1000);
  timer.unref();
  const shutdown = () => server.close(() => { clearInterval(timer); void drainEmails().then(closeRedis).finally(() => process.exit(0)); });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
};

startServer();
