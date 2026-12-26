import { client } from '../data/DB';
import { CheckoutError } from './errors';
import { getConfig } from './config';
import { toCents } from './pricing';
import { getStripe } from './stripeClient';
import { stripeCustomerFor } from './savedCards';
import { siteUrl } from './store';
import { accountMail } from './mailer';

/** True when a real Stripe key is present. Without it, paid-plan self-service is unavailable. */
export const billingConfigured = () => !!process.env.STRIPE_SECRET_KEY;

const day = 86_400_000;

export const applySubscription = async (p: {
  sellerId: number; planid: number; status: string; trialEnds?: string | null; currentPeriodEnd?: string | null;
  stripeSubscriptionId?: string | null; stripeCustomerId?: string | null;
}): Promise<void> => {
  await client.query(
    `INSERT INTO seller_subscriptions (seller_id, planid, status, trial_ends, current_period_end, stripe_subscription_id, stripe_customer_id)
     VALUES ($1,$2,$3,$4::date,$5::date,$6,$7)
     ON CONFLICT (seller_id) DO UPDATE SET planid = EXCLUDED.planid, status = EXCLUDED.status,
       trial_ends = EXCLUDED.trial_ends, current_period_end = EXCLUDED.current_period_end,
       stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, seller_subscriptions.stripe_subscription_id),
       stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, seller_subscriptions.stripe_customer_id),
       updatedat = now()`,
    [p.sellerId, p.planid, p.status, p.trialEnds ?? null, p.currentPeriodEnd ?? null, p.stripeSubscriptionId ?? null, p.stripeCustomerId ?? null]);
};

/** Starts Stripe Checkout for a paid plan, or applies a free/trial plan directly. */
export const startPlanCheckout = async (sellerId: number, planid: number, userid: number): Promise<{ started?: true; url?: string }> => {
  const plan = (await client.query(`SELECT planid, name, monthly_fee, trial_days FROM vendor_plans WHERE planid = $1 AND active`, [planid])).rows[0];
  if (!plan) throw new CheckoutError('NOT_FOUND', 'Plan not found');
  const fee = Number(plan.monthly_fee);
  const subscription = (await client.query(`SELECT 1 FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rowCount ?? 0;

  if (fee <= 0) {
    const current = (await client.query(`SELECT stripe_subscription_id FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0];
    if (current?.stripe_subscription_id) {
      // Never leave Stripe charging for a plan the seller has left.
      if (!billingConfigured()) throw new CheckoutError('INVALID_STATE', 'Cancel your paid plan before switching to a free one. Online billing is not configured.');
      await getStripe().subscriptions.cancel(current.stripe_subscription_id);
      await client.query(`UPDATE seller_subscriptions SET stripe_subscription_id = NULL, cancel_at_period_end = false WHERE seller_id = $1`, [sellerId]);
    }
    await applySubscription({ sellerId, planid, status: 'active', currentPeriodEnd: new Date(Date.now() + 30 * day).toISOString().slice(0, 10) });
    return { started: true };
  }
  if (Number(plan.trial_days) > 0 && !subscription) {
    const trialEnds = new Date(Date.now() + Number(plan.trial_days) * day).toISOString().slice(0, 10);
    await applySubscription({ sellerId, planid, status: 'trial', trialEnds, currentPeriodEnd: trialEnds });
    return { started: true };
  }
  if (!billingConfigured()) throw new CheckoutError('INVALID_STATE', 'Online billing is not configured. Contact the store to change plans.');
  const customer = await stripeCustomerFor(userid);
  if (!customer) throw new CheckoutError('INVALID_STATE', 'Sign in with an account to subscribe.');
  // Stripe Tax is opt-in: it needs a registered tax account and the customer's address, so it stays off by default.
  const automaticTax = /^(1|true|yes|on)$/i.test((process.env.STRIPE_AUTOMATIC_TAX ?? '').trim());
  const session = await getStripe().checkout.sessions.create({
    mode: 'subscription',
    customer,
    ...(automaticTax ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto' as const } } : {}),
    line_items: [{
      quantity: 1,
      price_data: {
        currency: getConfig().currency,
        unit_amount: toCents(fee),
        recurring: { interval: 'month' },
        product_data: { name: `Seller plan: ${plan.name}` },
      },
    }],
    success_url: `${siteUrl()}/seller/plan?subscribed=1`,
    cancel_url: `${siteUrl()}/seller/plan?cancelled=1`,
    metadata: { seller_id: String(sellerId), plan_id: String(planid) },
    subscription_data: { metadata: { seller_id: String(sellerId), plan_id: String(planid) } },
  });
  return { url: session.url ?? undefined };
};

/** Stripe finished a subscription checkout. */
export const activateSubscriptionCheckout = async (session: { metadata?: Record<string, string> | null; subscription?: string | null; customer?: string | null }): Promise<void> => {
  const sellerId = Number(session.metadata?.seller_id);
  const planid = Number(session.metadata?.plan_id);
  if (!Number.isInteger(sellerId) || sellerId < 1 || !Number.isInteger(planid) || planid < 1) return;
  await applySubscription({
    sellerId, planid, status: 'active',
    currentPeriodEnd: new Date(Date.now() + 30 * day).toISOString().slice(0, 10),
    stripeSubscriptionId: session.subscription ?? null, stripeCustomerId: session.customer ?? null,
  });
};

/** Opens Stripe's billing portal so the seller can change the card or see invoices. */
export const startBillingPortal = async (sellerId: number): Promise<{ url: string }> => {
  if (!billingConfigured()) throw new CheckoutError('INVALID_STATE', 'Online billing is not configured.');
  const sub = (await client.query(`SELECT stripe_customer_id FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0];
  if (!sub?.stripe_customer_id) throw new CheckoutError('INVALID_STATE', 'There is no billing account yet. Choose a paid plan first.');
  const session = await getStripe().billingPortal.sessions.create({ customer: sub.stripe_customer_id, return_url: `${siteUrl()}/seller/plan` });
  if (!session.url) throw new CheckoutError('INVALID_STATE', 'Stripe did not return a billing link.');
  return { url: session.url };
};

/** Cancels a plan. A Stripe subscription runs to the end of the paid period; a free plan stops immediately. */
export const cancelPlan = async (sellerId: number): Promise<{ atPeriodEnd: boolean }> => {
  const sub = (await client.query(`SELECT stripe_subscription_id, status FROM seller_subscriptions WHERE seller_id = $1`, [sellerId])).rows[0];
  if (!sub) throw new CheckoutError('NOT_FOUND', 'You are not on a plan');
  if (sub.status === 'cancelled') return { atPeriodEnd: false };
  if (sub.stripe_subscription_id && billingConfigured()) {
    await getStripe().subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: true });
    await client.query(`UPDATE seller_subscriptions SET cancel_at_period_end = true, updatedat = now() WHERE seller_id = $1`, [sellerId]);
    return { atPeriodEnd: true };
  }
  await client.query(`UPDATE seller_subscriptions SET status = 'cancelled', cancel_at_period_end = true, updatedat = now() WHERE seller_id = $1`, [sellerId]);
  return { atPeriodEnd: false };
};

/** Emails the shop owner when a plan payment fails or the plan is cancelled. */
export const notifySubscriptionIssue = async (sellerId: number, kind: 'past_due' | 'cancelled'): Promise<void> => {
  try {
    const s = (await client.query(
      `SELECT s.company_name, COALESCE(u.email, s.email) AS email
       FROM sellers s LEFT JOIN users u ON u.userid = s.userid WHERE s.seller_id = $1`, [sellerId])).rows[0];
    if (!s?.email) return;
    const link = `${siteUrl()}/seller/plan`;
    const subject = kind === 'past_due' ? 'Your seller plan payment failed' : 'Your seller plan was cancelled';
    const body = kind === 'past_due'
      ? `<p>We could not charge the monthly fee for <strong>${s.company_name}</strong>.</p><p>New products and changes are paused until the plan is active again.</p><p><a href="${link}">Update your plan</a></p>`
      : `<p>The seller plan for <strong>${s.company_name}</strong> has been cancelled.</p><p><a href="${link}">Choose a plan</a> to keep selling.</p>`;
    await accountMail(`subscription_${kind}`, s.email, subject, body);
  } catch (err) { console.error('could not email the seller about their plan:', (err as Error).message); }
};

/** Keeps the local subscription in step with Stripe's subscription/invoice events. */
export const syncSubscription = async (sub: {
  id?: string | null; status?: string | null; current_period_end?: number | null;
  cancel_at_period_end?: boolean | null; metadata?: Record<string, string> | null;
}): Promise<void> => {
  const sellerId = Number(sub.metadata?.seller_id);
  if (!Number.isInteger(sellerId) || sellerId < 1) return;
  const status = sub.status === 'active' ? 'active' : sub.status === 'trialing' ? 'trial' : sub.status === 'past_due' ? 'past_due' : 'cancelled';
  const periodEnd = typeof sub.current_period_end === 'number' ? new Date(sub.current_period_end * 1000).toISOString().slice(0, 10) : null;
  await client.query(
    `UPDATE seller_subscriptions SET status = $2, current_period_end = COALESCE($3::date, current_period_end),
            stripe_subscription_id = COALESCE($4, stripe_subscription_id), cancel_at_period_end = COALESCE($5, cancel_at_period_end), updatedat = now()
     WHERE seller_id = $1`, [sellerId, status, periodEnd, sub.id ?? null, sub.cancel_at_period_end ?? null]);
};
