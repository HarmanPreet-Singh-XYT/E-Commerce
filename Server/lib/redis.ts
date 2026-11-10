import Redis from 'ioredis';

/**
 * Optional shared store (REDIS_URL). With several server copies behind a load balancer, in-memory counters would let
 * every copy hand out its own allowance; Redis makes them one. Without it, everything keeps working per process.
 */
let client: Redis | null | undefined;

export const redis = (): Redis | null => {
  if (client !== undefined) return client;
  const url = (process.env.REDIS_URL ?? '').trim();
  if (!url) return (client = null);
  client = new Redis(url, { maxRetriesPerRequest: 1, commandTimeout: 1000, retryStrategy: times => Math.min(times * 200, 2000) });
  client.on('error', err => console.error(`[redis]: ${err.message}`));
  return client;
};

export const redisDescribe = (): string => (redis() ? 'Redis (shared rate limits)' : 'memory (rate limits are per server process)');
export const closeRedis = async (): Promise<void> => { if (client) { await client.quit().catch(() => {}); } client = undefined; };
