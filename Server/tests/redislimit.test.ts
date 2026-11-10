import { afterAll, describe, expect, it } from 'vitest';
import Redis from 'ioredis';

// Needs a Redis: TEST_REDIS_URL=redis://localhost:56379 (CI starts one). Skipped without it.
const URL = process.env.TEST_REDIS_URL;
process.env.REDIS_URL = URL ?? '';

const fakeReq = (key: string) => ({ userId: key }) as never;
const hit = (mw: (req: never, res: never, next: () => void) => void, key: string) => new Promise<number>(resolve => {
  const res = { status: (c: number) => ({ json: () => resolve(c) }) } as never;
  mw(fakeReq(key), res, () => resolve(200));
});

describe.skipIf(!URL)('rate limits in Redis', () => {
  afterAll(async () => { const { closeRedis } = await import('../lib/redis'); await closeRedis(); });

  it('count in Redis, so another server process sees the same allowance', async () => {
    const { keyedLimiter } = await import('../middleware/rateLimit');
    const mw = keyedLimiter(2, 60, req => (req as { userId?: string }).userId, 'slow down') as never;
    expect(await hit(mw, 'shared-user')).toBe(200);
    expect(await hit(mw, 'shared-user')).toBe(200);
    expect(await hit(mw, 'shared-user')).toBe(429);
    expect(await hit(mw, 'someone-else')).toBe(200);
    const probe = new Redis(URL as string);
    const keys = await probe.keys('rl*shared-user');
    expect(keys.length).toBe(1);
    expect(Number(await probe.get(keys[0]))).toBeGreaterThanOrEqual(3);
    await probe.del(...keys, ...(await probe.keys('rl*someone-else')));
    await probe.quit();
  });
});

describe('when Redis is unreachable', () => {
  it('still limits, using this process’s memory, instead of failing requests', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:1'; // nothing listens here
    const { closeRedis } = await import('../lib/redis');
    await closeRedis();
    const { keyedLimiter } = await import('../middleware/rateLimit');
    const mw = keyedLimiter(1, 60, req => (req as { userId?: string }).userId, 'slow down') as never;
    expect(await hit(mw, 'u1')).toBe(200);
    expect(await hit(mw, 'u1')).toBe(429);
    await closeRedis();
  });
});
