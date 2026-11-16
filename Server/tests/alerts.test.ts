import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendAlert } from '../lib/logger';
import { disableSeedDemoAccount } from '../lib/preflight';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.ALERT_WEBHOOK_URL; });

describe('error alerts', () => {
  it('posts once per message per window and does nothing without a webhook', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendAlert('no webhook set');
    expect(fetchMock).not.toHaveBeenCalled();
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.com/x';
    await sendAlert('db is down');
    await sendAlert('db is down');
    await sendAlert('stripe is down');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).text).toContain('db is down');
  });
  it('never throws when the webhook is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.com/x';
    await expect(sendAlert('unreachable case')).resolves.toBeUndefined();
  });
});

describe('seed demo account', () => {
  const db = () => ({ query: vi.fn().mockResolvedValue({ rowCount: 1 }) });
  it('is switched off in production only', async () => {
    const prod = db(); await disableSeedDemoAccount(prod, { NODE_ENV: 'production' });
    expect(prod.query).toHaveBeenCalledOnce();
    const dev = db(); await disableSeedDemoAccount(dev, {});
    expect(dev.query).not.toHaveBeenCalled();
  });
  it('can be kept on purpose', async () => {
    const d = db(); await disableSeedDemoAccount(d, { NODE_ENV: 'production', KEEP_DEMO_ACCOUNT: 'true' });
    expect(d.query).not.toHaveBeenCalled();
  });
});
