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
import { sendAlert } from './lib/logger';
import { ensureDemoAccount } from './lib/demo';
import { disableSeedDemoAccount } from './lib/preflight';

const port = process.env.PORT || 3500;

process.on('unhandledRejection', reason => { console.error('[process]: unhandled rejection', reason); void sendAlert(`unhandled rejection: ${String(reason).slice(0, 300)}`); });
process.on('uncaughtException', err => {
  console.error('[process]: uncaught exception', err);
  void sendAlert(`uncaught exception, restarting: ${err.message}`).finally(() => process.exit(1));
});

const startServer = async () => {
  if (!runPreflight()) process.exit(1);
  await connectDB();
  if (process.env.AUTO_MIGRATE !== 'false') {
    const applied = await migrate(client);
    if (applied.length) console.log(`[db]: applied migrations: ${applied.join(', ')}`);
  }
  await disableSeedDemoAccount(client);
  if (await ensureDemoAccount()) console.log('[demo]: DEMO_MODE is on: visitors can sign in to a read-only admin demo account');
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
  const shutdown = () => {
    // Keep-alive connections would hold close() open until the orchestrator kills us, skipping the drain below.
    setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => { clearInterval(timer); void drainEmails().then(closeRedis).then(() => client.end()).catch(() => {}).finally(() => process.exit(0)); });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
};

startServer();
