import Stripe from 'stripe';
import { vi } from 'vitest';

/**
 * In-memory stand-in for the Stripe API. Only network calls are faked:
 * `webhooks` is the real implementation, so signature verification in the
 * tests is genuine.
 */
const real = new Stripe('sk_test_dummy');

type Intent = { id: string; amount: number; currency: string; status: string; client_secret: string; metadata: Record<string, string> };

export const store = {
  intents: new Map<string, Intent>(),
  refunds: [] as { payment_intent: string; amount?: number }[],
  seq: 0,
  failRefunds: false,
  failTransfers: false,
  transfers: [] as { amount: number; destination: string; currency: string }[],
  accounts: new Map<string, { id: string; details_submitted: boolean; capabilities: { transfers: string } }>(),
  customers: new Map<string, any>(),
  paymentMethods: new Map<string, { id: string; customer: string; card: { brand: string; last4: string; exp_month: number; exp_year: number } }>(),
  failCustomerSessions: false,
};

export const fakeStripe = {
  accounts: {
    create: vi.fn(async (_params: any) => {
      const id = `acct_test_${store.accounts.size + 1}`;
      store.accounts.set(id, { id, details_submitted: false, capabilities: { transfers: 'inactive' } });
      return { id };
    }),
    retrieve: vi.fn(async (id: string) => {
      const a = store.accounts.get(id);
      if (!a) throw new Error(`No such account: ${id}`);
      return { ...a };
    }),
  },
  customers: {
    create: vi.fn(async (params: any) => { const id = `cus_test_${++store.seq}`; store.customers.set(id, { id, ...params }); return { id, ...params }; }),
    del: vi.fn(async (id: string) => { store.customers.delete(id); for (const [k, pm] of store.paymentMethods) if (pm.customer === id) store.paymentMethods.delete(k); return { id, deleted: true }; }),
  },
  customerSessions: {
    create: vi.fn(async (params: any) => {
      if (store.failCustomerSessions) throw new Error('Customer sessions are unavailable');
      return { id: `cuss_test_${++store.seq}`, customer: params.customer, client_secret: `cuss_secret_${params.customer}` };
    }),
  },
  paymentMethods: {
    list: vi.fn(async (params: { customer: string }) => ({ data: [...store.paymentMethods.values()].filter(pm => pm.customer === params.customer) })),
    retrieve: vi.fn(async (id: string) => { const pm = store.paymentMethods.get(id); if (!pm) throw Object.assign(new Error(`No such PaymentMethod: ${id}`), { statusCode: 404 }); return { ...pm }; }),
    detach: vi.fn(async (id: string) => { const pm = store.paymentMethods.get(id); store.paymentMethods.delete(id); return { ...pm, customer: null }; }),
  },
  accountLinks: { create: vi.fn(async (p: any) => ({ url: `https://connect.stripe.test/onboard/${p.account}` })) },
  transfers: {
    create: vi.fn(async (params: { amount: number; destination: string; currency: string }) => {
      if (store.failTransfers) throw new Error('Insufficient funds in Stripe account');
      store.transfers.push(params);
      return { id: `tr_test_${store.transfers.length}`, ...params };
    }),
  },
  checkout: {
    sessions: {
      create: vi.fn(async (params: any) => {
        const id = `cs_test_${++store.seq}`;
        return { id, url: `https://checkout.stripe.test/${id}`, subscription: `sub_test_${store.seq}`, customer: params.customer, metadata: params.metadata ?? {}, mode: params.mode };
      }),
    },
  },
  subscriptions: {
    retrieve: vi.fn(async (id: string) => ({ id, status: 'active', current_period_end: Math.floor(Date.now() / 1000) + 30 * 86_400, metadata: {}, cancel_at_period_end: false })),
    update: vi.fn(async (id: string, params: any) => ({ id, ...params })),
  },
  billingPortal: {
    sessions: { create: vi.fn(async (_params: any) => ({ url: 'https://billing.stripe.test/session' })) },
  },
  webhooks: real.webhooks,
  paymentIntents: {
    create: vi.fn(async (params: any) => {
      const id = `pi_test_${++store.seq}`;
      const intent: Intent = {
        id, amount: params.amount, currency: params.currency, status: 'requires_payment_method',
        client_secret: `${id}_secret`, metadata: params.metadata ?? {},
      };
      store.intents.set(id, intent);
      return intent;
    }),
    retrieve: vi.fn(async (id: string) => {
      const i = store.intents.get(id);
      if (!i) throw Object.assign(new Error(`No such payment_intent: ${id}`), { statusCode: 404 });
      return { ...i };
    }),
  },
  refunds: {
    create: vi.fn(async (params: { payment_intent: string; amount?: number }) => {
      if (store.failRefunds) throw new Error('Stripe refund failed');
      store.refunds.push(params);
      return { id: `re_test_${store.refunds.length}`, ...params };
    }),
  },
};

export const setIntentStatus = (id: string, status: string) => { store.intents.get(id)!.status = status; };

export const resetStripe = () => {
  store.intents.clear();
  store.refunds.length = 0;
  store.failRefunds = false;
  store.failTransfers = false;
  store.transfers.length = 0;
  store.accounts.clear();
  store.customers.clear();
  store.paymentMethods.clear();
  store.failCustomerSessions = false;
  fakeStripe.checkout.sessions.create.mockClear();
  fakeStripe.subscriptions.retrieve.mockClear();
  fakeStripe.subscriptions.update.mockClear();
  fakeStripe.billingPortal.sessions.create.mockClear();
  fakeStripe.paymentIntents.create.mockClear();
  fakeStripe.paymentIntents.retrieve.mockClear();
  fakeStripe.customers.create.mockClear();
  fakeStripe.customers.del.mockClear();
  fakeStripe.customerSessions.create.mockClear();
  fakeStripe.refunds.create.mockClear();
};

/** Builds a validly signed webhook request body + header for the given event. */
export const signedEvent = (type: string, object: Record<string, unknown>, id = `evt_${Math.random().toString(36).slice(2)}`) => {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  const header = real.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET as string });
  return { id, payload, header };
};
