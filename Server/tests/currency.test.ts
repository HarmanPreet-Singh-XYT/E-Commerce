import { beforeEach, describe, expect, it } from 'vitest';
import { fakeStripe, setIntentStatus, store } from './fakeStripe';
import { api, db, makeProduct, makeUser, orderRow, resetData } from './helpers';
import { addCurrency, chargeMinor, refreshRates, resolveCurrency } from '../lib/currency';
import { cancelOrder, fulfillIntent, placeCodOrder, refundOrder, refundMinorFor, syncRefundFromStripe } from '../lib/orders';
import { setOverride } from '../lib/config';

beforeEach(resetData);

const enable = async (admin: { token: string }, code: string, rate?: number) =>
  api.put(`/api/admin/currencies/${code}`, { enabled: true, ...(rate ? { rate } : {}) }, admin.token);
type Prod = Awaited<ReturnType<typeof makeProduct>>;
const intentIn = (u: { userid: number }, p: Prod, currency?: string, extra: object = {}) =>
  api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid, ...(currency ? { currency } : {}), ...extra });
const payAndFulfil = async (u: { userid: number }, p: Prod, currency?: string) => {
  const res = await intentIn(u, p, currency);
  const intent = [...store.intents.values()].at(-1)!;
  setIntentStatus(intent.id, 'succeeded');
  const { orderid } = await fulfillIntent({ ...intent, status: 'succeeded' } as never);
  return { res, intent, orderid };
};
const payment = async (orderid: number) => (await db.query(`SELECT currency, fx_rate, charge_minor, refunded_charge_minor, refunded_amount, amount, paymentstatus FROM payments WHERE orderid = $1`, [orderid])).rows[0];

describe('which currencies customers can use', () => {
  it('offers only the store currency until an admin switches others on', async () => {
    const admin = await makeUser('admin');
    expect((await api.get('/api/currencies')).body).toEqual({ base: 'USD', currencies: [{ code: 'USD', name: 'US dollar', rate: 1, decimals: 2, base: true }] });
    expect((await enable(admin, 'EUR', 0.9)).status).toBe(200);
    const list = (await api.get('/api/currencies')).body.currencies;
    expect(list.map((c: any) => c.code)).toEqual(['USD', 'EUR']);
    expect(list[1]).toMatchObject({ rate: 0.9, decimals: 2, base: false });
  });

  it('adds the conversion markup to the rate customers see and pay', async () => {
    const admin = await makeUser('admin');
    await enable(admin, 'EUR', 0.9);
    setOverride('fxMarkupPercent', '2');
    expect((await api.get('/api/currencies')).body.currencies[1].rate).toBeCloseTo(0.918, 6);
    expect((await api.get('/api/admin/currencies', admin.token)).body.currencies.find((c: any) => c.code === 'EUR')).toMatchObject({ rate: 0.9, effective_rate: 0.918 });
  });

  it('is managed by admins only, with sensible limits', async () => {
    const admin = await makeUser('admin'); const plain = await makeUser();
    expect((await api.get('/api/admin/currencies', plain.token)).status).toBe(403);
    expect((await api.put('/api/admin/currencies/EUR', { enabled: true }, plain.token)).status).toBe(403);
    expect((await api.put('/api/admin/currencies/USD', { rate: 2 }, admin.token)).status).toBe(400); // the base stays at 1
    expect((await api.put('/api/admin/currencies/EUR', { rate: -1 }, admin.token)).status).toBe(400);
    expect((await api.put('/api/admin/currencies/EUR', { rate: 'x' }, admin.token)).status).toBe(400);
    expect((await api.put('/api/admin/currencies/ZZZ', { rate: 2 }, admin.token)).status).toBe(404);
    expect((await api.put('/api/admin/currencies/EURO', { rate: 2 }, admin.token)).status).toBe(400);
    expect((await api.post('/api/admin/currencies', { code: 'CZK', name: 'TEST Czech koruna', rate: 23.5 }, admin.token)).status).toBe(201);
    expect((await api.post('/api/admin/currencies', { code: 'CZK', name: 'TEST Czech koruna', rate: 23.5 }, admin.token)).status).toBe(400); // already there
    expect((await api.put('/api/admin/currencies/CZK', { rate: 24, enabled: true }, admin.token)).status).toBe(200);
    expect((await api.get('/api/currencies')).body.currencies.map((c: any) => c.code)).toContain('CZK');
  });

  it('refreshes rates from a rates service for the currencies already listed', async () => {
    await addCurrency('CZK', 'TEST Czech koruna', 20, 2);
    const seen: string[] = [];
    const fake = (async (url: string) => { seen.push(url); return { ok: true, status: 200, json: async () => ({ rates: { EUR: 0.95, CZK: 24.1, XXX: 3, USD: 9, JPY: -4 } }) }; }) as never;
    const r = await refreshRates(fake);
    expect(seen[0]).toContain('base=USD');
    expect(r.codes.sort()).toEqual(['CZK', 'EUR']); // unknown codes, the base and bad numbers are skipped
    expect(Number((await db.query(`SELECT rate FROM currencies WHERE code = 'EUR'`)).rows[0].rate)).toBe(0.95);
    expect((await db.query(`SELECT source FROM currencies WHERE code = 'EUR'`)).rows[0].source).toBe('auto');
    await expect(refreshRates((async () => ({ ok: false, status: 503, json: async () => ({}) })) as never)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(refreshRates((async () => ({ ok: true, status: 200, json: async () => ({ nope: 1 }) })) as never)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });
});

describe('paying by card in the customer’s currency', () => {
  it('charges the base amount times the rate, in that currency, and saves what was charged', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9);
    const p = await makeProduct({ price: 42.5 }); // 42.50 + 5.00 shipping = 47.50 USD
    const { res, intent, orderid } = await payAndFulfil(u, p, 'eur');
    expect(intent.currency).toBe('eur');
    expect(intent.amount).toBe(Math.round(4750 * 0.9)); // 4275 euro cents
    expect(res.body.charge).toEqual({ currency: 'EUR', amount: 4275, decimals: 2 });
    expect(res.body.pricing.total).toBe(47.5); // the store's own accounts stay in the base currency
    expect(await payment(orderid)).toMatchObject({ currency: 'EUR', amount: '47.50', paymentstatus: 'Confirmed' });
    expect(Number((await payment(orderid)).fx_rate)).toBe(0.9);
    expect(Number((await payment(orderid)).charge_minor)).toBe(4275);
  });

  it('uses whole units for currencies without minor units (yen)', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'JPY', 150);
    const p = await makeProduct({ price: 20 }); // 25.00 USD
    const { intent, orderid } = await payAndFulfil(u, p, 'JPY');
    expect(intent.currency).toBe('jpy');
    expect(intent.amount).toBe(3750); // 25 * 150 yen, not 375000
    expect(Number((await payment(orderid)).charge_minor)).toBe(3750);
    expect(chargeMinor(2500, { rate: 150, decimals: 0 })).toBe(3750);
  });

  it('applies the markup to what is charged', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9); setOverride('fxMarkupPercent', '3');
    const p = await makeProduct({ price: 95 }); // 100.00 USD
    await intentIn(u, p, 'EUR');
    expect([...store.intents.values()][0].amount).toBe(Math.round(10000 * 0.9 * 1.03));
  });

  it('stays in the store currency when none is chosen, and refuses currencies that are off or unknown', async () => {
    const u = await makeUser(); const p = await makeProduct({ price: 10 });
    const plain = await intentIn(u, p);
    expect(plain.status).toBe(200);
    expect([...store.intents.values()][0]).toMatchObject({ currency: 'usd', amount: 1500 });
    expect((await intentIn(u, p, 'EUR')).status).toBe(400);  // listed but switched off
    expect((await intentIn(u, p, 'XYZ')).status).toBe(400);  // not listed
    expect((await intentIn(u, p, 'eu')).status).toBe(400);   // not a currency code
    expect(fakeStripe.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it('refuses a payment that was made in a different amount or currency than was asked for', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9);
    const p = await makeProduct({ price: 10 });
    await intentIn(u, p, 'EUR');
    const intent = [...store.intents.values()][0];
    await expect(fulfillIntent({ ...intent, status: 'succeeded', currency: 'usd' } as never)).rejects.toMatchObject({ code: 'PAYMENT_NOT_VERIFIED' }); // right number, wrong currency
    await expect(fulfillIntent({ ...intent, status: 'succeeded', amount: intent.amount - 1 } as never)).rejects.toMatchObject({ code: 'PAYMENT_NOT_VERIFIED' });
    expect((await fulfillIntent({ ...intent, status: 'succeeded' } as never)).created).toBe(true);
  });
});

describe('cash on delivery in the customer’s currency', () => {
  it('records the currency and what to collect, and refuses a currency that is off', async () => {
    const admin = await makeUser('admin'); const u = await makeUser(); const p = await makeProduct({ price: 10 });
    await enable(admin, 'GBP', 0.8);
    const { orderid } = await placeCodOrder({ userid: u.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1 }], currency: 'GBP' });
    // 10 + 5 shipping + 15 cash-on-delivery fee = 30 USD
    expect(await payment(orderid)).toMatchObject({ currency: 'GBP', amount: '30.00' });
    expect(Number((await payment(orderid)).charge_minor)).toBe(2400);
    await expect(placeCodOrder({ userid: u.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1 }], currency: 'CAD' })).rejects.toMatchObject({ code: 'INVALID' });
    const plain = await placeCodOrder({ userid: u.userid, items: [{ productid: p.productid, colorid: p.colorid, sizeid: p.sizeid, quantity: 1 }] });
    expect(await payment(plain.orderid)).toMatchObject({ currency: 'USD', charge_minor: '3000' });
  });
});

describe('refunds go back in the currency that was paid', () => {
  const setup = async (price = 42.5) => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9);
    const p = await makeProduct({ price });
    const paid = await payAndFulfil(u, p, 'EUR');
    return { admin, u, p, ...paid };
  };
  const lastRefund = () => store.refunds.at(-1)!;

  it('cancelling refunds exactly what was charged, to the cent', async () => {
    const { orderid } = await setup(); // charged 4275 EUR cents for 47.50 USD
    await cancelOrder(orderid);
    expect(store.refunds).toHaveLength(1);
    expect(lastRefund().amount).toBe(4275);
    expect(await payment(orderid)).toMatchObject({ paymentstatus: 'Refunded', refunded_charge_minor: '4275' });
  });

  it('a partial refund is in euros in proportion, and the last one takes whatever is left', async () => {
    const { orderid } = await setup(); // 47.50 USD <-> 4275 EUR
    await refundOrder(orderid, { amount: 10 });
    expect(lastRefund().amount).toBe(Math.round(1000 * 4275 / 4750)); // 900
    await refundOrder(orderid, { amount: 17.5 });
    expect(lastRefund().amount).toBe(Math.round(1750 * 4275 / 4750)); // 1575
    await refundOrder(orderid, {}); // the rest: 20 USD
    const total = store.refunds.reduce((n, r) => n + (r.amount ?? 0), 0);
    expect(total).toBe(4275); // never more, never less than was charged
    expect(await payment(orderid)).toMatchObject({ paymentstatus: 'Refunded', refunded_charge_minor: '4275' });
  });

  it('a refund made in the Stripe dashboard (in euros) is brought back to the store currency', async () => {
    const { orderid, intent } = await setup();
    await syncRefundFromStripe(intent.id, 2138); // about half of 4275
    const p = await payment(orderid);
    expect(Number(p.refunded_amount)).toBeCloseTo(47.5 * 2138 / 4275, 1);
    expect(p.paymentstatus).toBe('Partially Refunded');
    await syncRefundFromStripe(intent.id, 4275);
    expect(await payment(orderid)).toMatchObject({ paymentstatus: 'Refunded', refunded_amount: '47.50' });
  });

  it('works out the amount the same way for orders paid before currencies existed', () => {
    expect(refundMinorFor({ orderid: 1, paymentgateway_id: 'pi', paid_amount: '47.50', refunded_amount: '0', charge_minor: null }, 1000)).toBe(1000);
    expect(refundMinorFor({ orderid: 1, paymentgateway_id: 'pi', paid_amount: '47.50', refunded_amount: '0', charge_minor: 4750, refunded_charge_minor: 0 }, 1000)).toBe(1000);
    expect(refundMinorFor({ orderid: 1, paymentgateway_id: 'pi', paid_amount: '100', refunded_amount: '0', charge_minor: 90, refunded_charge_minor: 0 }, 100000)).toBe(90);
  });
});

describe('resolving a currency', () => {
  it('treats blank as the store currency and ignores case', async () => {
    const admin = await makeUser('admin');
    await enable(admin, 'EUR', 0.9);
    expect((await resolveCurrency('')).code).toBe('USD');
    expect((await resolveCurrency(undefined)).base).toBe(true);
    expect((await resolveCurrency(' eur ')).code).toBe('EUR');
  });
});

describe('what the customer is shown afterwards', () => {
  it('puts the charged amount on the invoice and in the order email, and nothing extra for store-currency orders', async () => {
    const { loadInvoice } = await import('../lib/invoice');
    const { loadOrderEmailData } = await import('../lib/mailer');
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9);
    const p = await makeProduct({ price: 42.5 });
    const { orderid } = await payAndFulfil(u, p, 'EUR');
    const inv = await loadInvoice(db as never, orderid);
    expect(inv?.charged).toMatchObject({ code: 'EUR', text: expect.stringContaining('42.75') });
    expect((await loadOrderEmailData(db as never, orderid))?.charged).toMatchObject({ code: 'EUR', rate: 0.9 });

    const q = await makeProduct({ price: 10 });
    const { orderid: plain } = await placeCodOrder({ userid: u.userid, items: [{ productid: q.productid, colorid: q.colorid, sizeid: q.sizeid, quantity: 1 }] });
    expect((await loadInvoice(db as never, plain))?.charged).toBeUndefined();
    expect((await loadOrderEmailData(db as never, plain))?.charged).toBeUndefined();
  });

  it('lists the currency and rate on the customer’s own orders', async () => {
    const admin = await makeUser('admin'); const u = await makeUser();
    await enable(admin, 'EUR', 0.9);
    const p = await makeProduct({ price: 10 });
    await payAndFulfil(u, p, 'EUR');
    const list = await api.post('/api/user/orders', {}, u.token);
    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({ currency: 'EUR' });
    expect(Number(list.body.data[0].fx_rate)).toBe(0.9);
  });
});

describe('automatic rate refresh', () => {
  it('only runs when switched on, and not more than every 12 hours', async () => {
    const { refreshRatesIfDue } = await import('../lib/housekeeping');
    delete process.env.FX_AUTO_REFRESH;
    expect(await refreshRatesIfDue()).toBe(0);
    process.env.FX_AUTO_REFRESH = 'on';
    const real = globalThis.fetch; let calls = 0;
    globalThis.fetch = (async () => { calls++; return { ok: true, status: 200, json: async () => ({ rates: { EUR: 0.93 } }) }; }) as never;
    try {
      expect(await refreshRatesIfDue()).toBe(1);
      expect(await refreshRatesIfDue()).toBe(0); // just refreshed
      expect(calls).toBe(1);
      await db.query(`UPDATE currencies SET updated_at = now() - interval '13 hours' WHERE source = 'auto'`);
      expect(await refreshRatesIfDue()).toBe(1);
    } finally { globalThis.fetch = real; delete process.env.FX_AUTO_REFRESH; }
  });
});
