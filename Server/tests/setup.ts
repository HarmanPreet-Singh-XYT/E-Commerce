import './env';
import { vi } from 'vitest';

vi.mock('../lib/stripeClient', async () => {
  const { fakeStripe } = await import('./fakeStripe');
  return { getStripe: () => fakeStripe };
});
