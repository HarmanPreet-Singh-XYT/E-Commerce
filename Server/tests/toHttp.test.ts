import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/logger', () => ({ log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
import { toHttp, CheckoutError } from '../lib/errors';

describe('toHttp', () => {
  it('keeps checkout errors as they are', () => {
    expect(toHttp(new CheckoutError('OUT_OF_STOCK', 'Sold out')).status).toBe(409);
  });
  it('answers a rejected card-provider key as 503 with a code, not a bare 500', () => {
    const r = toHttp(Object.assign(new Error('Invalid API Key'), { type: 'StripeAuthenticationError' }));
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('PAYMENT_UNAVAILABLE');
  });
  it('still hides unknown errors behind a generic 500', () => {
    expect(toHttp(new Error('boom'))).toEqual({ status: 500, body: { error: 'Internal Server Error' } });
  });
});
