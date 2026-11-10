import { beforeEach, describe, expect, it } from 'vitest';
import { api, db, makeProduct, makeUser, resetData } from './helpers';
import { fakeStripe, store } from './fakeStripe';
import { eraseAccount } from '../lib/account';

beforeEach(resetData);

const addCard = (customer: string, id: string, last4 = '4242') => store.paymentMethods.set(id, { id, customer, card: { brand: 'visa', last4, exp_month: 12, exp_year: 2031 } });
const startCardCheckout = async (u: { token: string; userid: number }) => {
  const p = await makeProduct({ stock: 5 });
  return api.post('/api/create/payment/create-payment-intent', { item: p.productid, userID: u.userid, colorID: p.colorid, sizeID: p.sizeid, quantity: 1 }, u.token);
};

describe('saved cards at checkout', () => {
  it('creates the customer once, attaches it to the payment, and hands the form a session for saving and re-offering cards', async () => {
    const u = await makeUser();
    const first = await startCardCheckout(u);
    expect(first.status).toBe(200);
    expect(first.body.customerSessionClientSecret).toMatch(/^cuss_secret_cus_test_/);
    const cid = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [u.userid])).rows[0].stripe_customer_id;
    expect(cid).toMatch(/^cus_test_/);
    expect(fakeStripe.paymentIntents.create).toHaveBeenLastCalledWith(expect.objectContaining({ customer: cid }));
    expect(fakeStripe.customerSessions.create).toHaveBeenLastCalledWith(expect.objectContaining({
      customer: cid, components: { payment_element: expect.objectContaining({ enabled: true, features: expect.objectContaining({ payment_method_save: 'enabled', payment_method_redisplay: 'enabled', payment_method_remove: 'enabled' }) }) },
    }));
    await startCardCheckout(u);
    expect(fakeStripe.customers.create).toHaveBeenCalledTimes(1); // the same customer is reused
  });

  it('still lets the customer pay when saved cards are unavailable', async () => {
    const u = await makeUser();
    store.failCustomerSessions = true;
    const r = await startCardCheckout(u);
    expect(r.status).toBe(200);
    expect(r.body.clientSecret).toBeTruthy();
    expect(r.body.customerSessionClientSecret).toBeNull();
    expect(fakeStripe.paymentIntents.create.mock.calls.at(-1)?.[0].customer).toBeUndefined();
  });
});

describe('managing saved cards', () => {
  it('lists only the signed-in customer’s own cards, without anything but the safe parts', async () => {
    const a = await makeUser(); const b = await makeUser();
    await startCardCheckout(a); await startCardCheckout(b);
    const ca = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [a.userid])).rows[0].stripe_customer_id;
    const cb = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [b.userid])).rows[0].stripe_customer_id;
    addCard(ca, 'pm_test_aaaaaa', '4242'); addCard(cb, 'pm_test_bbbbbb', '1881');
    const list = await api.get('/api/user/saved-cards', a.token);
    expect(list.status).toBe(200);
    expect(list.body.cards).toEqual([{ id: 'pm_test_aaaaaa', brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2031 }]);
    expect((await api.get('/api/user/saved-cards')).status).toBe(401);
    expect((await api.get('/api/user/saved-cards', (await makeUser()).token)).body.cards).toEqual([]); // never paid by card: nothing at Stripe yet
  });

  it('removes a card of their own and refuses anyone else’s', async () => {
    const a = await makeUser(); const b = await makeUser();
    await startCardCheckout(a); await startCardCheckout(b);
    const ca = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [a.userid])).rows[0].stripe_customer_id;
    const cb = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [b.userid])).rows[0].stripe_customer_id;
    addCard(ca, 'pm_test_aaaaaa'); addCard(cb, 'pm_test_bbbbbb');
    expect((await api.delete('/api/user/saved-cards/pm_test_bbbbbb', {}, a.token)).status).toBe(404);
    expect(store.paymentMethods.has('pm_test_bbbbbb')).toBe(true);
    expect((await api.delete('/api/user/saved-cards/not-a-card', {}, a.token)).status).toBe(404);
    expect((await api.delete('/api/user/saved-cards/pm_test_aaaaaa', {}, a.token)).status).toBe(200);
    expect(store.paymentMethods.has('pm_test_aaaaaa')).toBe(false);
    expect((await api.delete('/api/user/saved-cards/pm_test_aaaaaa', {}, a.token)).status).toBe(404);
  });

  it('are removed with the account', async () => {
    const u = await makeUser();
    await startCardCheckout(u);
    const cid = (await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [u.userid])).rows[0].stripe_customer_id;
    addCard(cid, 'pm_test_gone01');
    await eraseAccount(u.userid);
    expect(fakeStripe.customers.del).toHaveBeenCalledWith(cid);
    expect(store.paymentMethods.size).toBe(0);
    expect((await db.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [u.userid])).rows[0].stripe_customer_id).toBeNull();
  });
});
