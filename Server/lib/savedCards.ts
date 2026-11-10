import { client } from '../data/DB';
import { CheckoutError } from './errors';
import { getStripe } from './stripeClient';

/**
 * Saved cards live at Stripe, never here: we keep only the customer's Stripe id. Stripe's payment form shows a "save this
 * card" choice and re-offers saved cards through a short-lived customer session created at checkout.
 */
export const stripeCustomerFor = async (userid: number, create = true): Promise<string | null> => {
  const u = (await client.query(`SELECT email, username, stripe_customer_id, is_guest FROM users WHERE userid = $1 AND deleted_at IS NULL`, [userid])).rows[0];
  if (!u || u.is_guest) return null; // guests have nothing to come back to
  if (u.stripe_customer_id) return u.stripe_customer_id;
  if (!create) return null;
  const c = await getStripe().customers.create({ email: u.email, name: u.username, metadata: { userID: String(userid) } });
  // Two checkouts at once may both create one; the first to save wins and the other is dropped.
  const r = await client.query(`UPDATE users SET stripe_customer_id = $2 WHERE userid = $1 AND stripe_customer_id IS NULL RETURNING stripe_customer_id`, [userid, c.id]);
  if (r.rowCount) return c.id;
  void getStripe().customers.del(c.id).catch(() => {});
  return (await client.query(`SELECT stripe_customer_id FROM users WHERE userid = $1`, [userid])).rows[0].stripe_customer_id;
};

/** What the payment form needs to show and save cards for this customer. Never blocks a payment: on any failure there is simply no saved-card feature. */
export const savedCardSession = async (userid: number): Promise<{ customer: string; customerSessionClientSecret: string } | null> => {
  try {
    const customer = await stripeCustomerFor(userid);
    if (!customer) return null;
    const s = await getStripe().customerSessions.create({
      customer,
      components: { payment_element: { enabled: true, features: { payment_method_redisplay: 'enabled', payment_method_save: 'enabled', payment_method_save_usage: 'off_session', payment_method_remove: 'enabled' } } },
    });
    return s.client_secret ? { customer, customerSessionClientSecret: s.client_secret } : null;
  } catch (err) {
    console.error('saved cards unavailable for this checkout:', (err as Error).message);
    return null;
  }
};

export interface SavedCard { id: string; brand: string; last4: string; exp_month: number; exp_year: number }

export const listSavedCards = async (userid: number): Promise<SavedCard[]> => {
  const customer = await stripeCustomerFor(userid, false);
  if (!customer) return [];
  const list = await getStripe().paymentMethods.list({ customer, type: 'card', limit: 20 });
  return list.data.map(pm => ({ id: pm.id, brand: pm.card?.brand ?? 'card', last4: pm.card?.last4 ?? '', exp_month: pm.card?.exp_month ?? 0, exp_year: pm.card?.exp_year ?? 0 }));
};

export const removeSavedCard = async (userid: number, paymentMethodId: string): Promise<void> => {
  const customer = await stripeCustomerFor(userid, false);
  // The card must belong to this customer's Stripe record: ids from anyone else's account answer "not found".
  const pm = customer ? await getStripe().paymentMethods.retrieve(paymentMethodId).catch(() => null) : null;
  if (!customer || !pm || pm.customer !== customer) throw new CheckoutError('NOT_FOUND', 'Card not found');
  await getStripe().paymentMethods.detach(paymentMethodId);
};

/** Removes the Stripe customer (and with it every saved card) when an account is erased. Best effort. */
export const deleteStripeCustomer = async (customerId: string | null | undefined): Promise<void> => {
  if (customerId) await getStripe().customers.del(customerId).catch(err => console.error('could not delete the Stripe customer:', (err as Error).message));
};
