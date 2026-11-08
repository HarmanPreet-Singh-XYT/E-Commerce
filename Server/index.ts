import 'dotenv/config';
import { createApp } from './app';
import { connectDB } from './data/DB';
import { drainEmails } from './lib/mailer';
import { runHousekeeping } from './lib/housekeeping';
import { migrate } from './scripts/migrate';
import { loadSettings } from './lib/config';
import { client } from './data/DB';

const port = process.env.PORT || 3500;

const startServer = async () => {
  await connectDB();
  if (process.env.AUTO_MIGRATE !== 'false') {
    const applied = await migrate(client);
    if (applied.length) console.log(`[db]: applied migrations: ${applied.join(', ')}`);
  }
  await loadSettings();
  // Other instances may save settings too; pick those up without a restart.
  setInterval(() => { loadSettings().catch(err => console.error('settings refresh failed', err)); }, 60_000).unref();
  const server = createApp().listen(port, () => {
    console.log(`[server]: Server is running at Port ${port}`);
  });
  // Hourly: prune stale rows and send abandoned-cart reminders. Not in test runs.
  const timer = setInterval(runHousekeeping, 60 * 60 * 1000);
  timer.unref();
  const shutdown = () => server.close(() => { clearInterval(timer); void drainEmails().finally(() => process.exit(0)); });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
};

startServer();
