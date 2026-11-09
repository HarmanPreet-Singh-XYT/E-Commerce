import { client } from '../data/DB';
import { CheckoutError } from './errors';
import { getStripe } from './stripeClient';
import { siteUrl } from './store';

/**
 * Stripe Connect Express accounts let sellers receive payouts automatically. The store collects customer payments on its
 * own Stripe account and, when an admin pays a seller out, sends a transfer to the seller's connected account.
 */
export const startOnboarding = async (sellerId: number): Promise<string> => {
  const s = (await client.query(`SELECT seller_id, email, company_name, stripe_account_id FROM sellers WHERE seller_id = $1 AND userid IS NOT NULL`, [sellerId])).rows[0];
  if (!s) throw new CheckoutError('NOT_FOUND', 'Seller not found');
  const stripe = getStripe();
  let account = s.stripe_account_id as string | null;
  if (!account) {
    const created = await stripe.accounts.create({
      type: 'express', email: s.email ?? undefined, business_profile: { name: s.company_name },
      capabilities: { transfers: { requested: true } }, metadata: { seller_id: String(sellerId) },
    });
    account = created.id;
    await client.query(`UPDATE sellers SET stripe_account_id = $2 WHERE seller_id = $1`, [sellerId, account]);
  }
  const link = await stripe.accountLinks.create({
    account, type: 'account_onboarding',
    refresh_url: `${siteUrl()}/seller/profile?stripe=refresh`, return_url: `${siteUrl()}/seller/profile?stripe=return`,
  });
  return link.url;
};

/** Asks Stripe whether the seller can receive transfers yet, and remembers the answer. */
export const refreshConnectStatus = async (sellerId: number): Promise<{ connected: boolean; ready: boolean }> => {
  const s = (await client.query(`SELECT stripe_account_id FROM sellers WHERE seller_id = $1`, [sellerId])).rows[0];
  if (!s?.stripe_account_id) return { connected: false, ready: false };
  const acct = await getStripe().accounts.retrieve(s.stripe_account_id);
  const ready = !!acct.details_submitted && acct.capabilities?.transfers === 'active';
  await client.query(`UPDATE sellers SET stripe_ready = $2 WHERE seller_id = $1`, [sellerId, ready]);
  return { connected: true, ready };
};
