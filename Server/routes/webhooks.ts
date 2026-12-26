import express, { Request, Response } from 'express';
import { client } from '../data/DB';
import { fulfillIntent, failIntent, syncRefundFromStripe, settlePreorderBalance } from '../lib/orders';
import { CheckoutError } from '../lib/errors';
import { getStripe, StripeEvent } from '../lib/stripeClient';
import { activateSubscriptionCheckout, notifySubscriptionIssue, syncSubscription } from '../lib/subscriptions';

const router = express.Router();

/**
 * Stripe is the source of truth for payment state. Signature-verified,
 * replay-safe (stripe_events) and idempotent: the browser callback and this
 * webhook can arrive in either order, or repeatedly, without double-ordering.
 */
const handle = async (event: StripeEvent): Promise<void> => {
  switch (event.type) {
    case 'payment_intent.succeeded': {
      // Events can be delayed or reordered, so act on the intent's current
      // state from Stripe rather than on the (possibly stale) payload.
      let intent;
      try {
        intent = await getStripe().paymentIntents.retrieve((event.data.object as any).id);
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.code === 'resource_missing') return;
        throw err;
      }
      // A pre-order balance is a separate charge with no new checkout snapshot.
      if (intent.metadata?.purpose === 'balance') {
        await settlePreorderBalance(intent);
        return;
      }
      try {
        await fulfillIntent(intent);
      } catch (err) {
        // Intents we never snapshotted (other products on the same Stripe account) are not ours.
        if (err instanceof CheckoutError && err.code === 'NOT_FOUND') return;
        // Stock ran out after payment: fulfillIntent already refunded it. Acknowledge so Stripe stops retrying.
        if (err instanceof CheckoutError && (err.details as any)?.refunded) return;
        throw err;
      }
      return;
    }
    case 'payment_intent.payment_failed':
    case 'payment_intent.canceled':
      await failIntent((event.data.object as any).id);
      return;
    case 'charge.refunded': {
      const charge = event.data.object as any;
      if (charge.payment_intent) await syncRefundFromStripe(String(charge.payment_intent), charge.amount_refunded);
      return;
    }
    case 'checkout.session.completed': {
      const session = event.data.object as any;
      if (session.mode === 'subscription') await activateSubscriptionCheckout(session);
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const sub = event.data.object as any;
      await syncSubscription(sub);
      const sellerId = Number(sub.metadata?.seller_id);
      if (event.type === 'customer.subscription.deleted' && Number.isInteger(sellerId)) await notifySubscriptionIssue(sellerId, 'cancelled');
      return;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object as any;
      const metadata = invoice.subscription_details?.metadata ?? invoice.metadata;
      if (metadata?.seller_id) {
        await syncSubscription({
          id: invoice.subscription ?? null,
          status: event.type === 'invoice.paid' ? 'active' : 'past_due',
          current_period_end: invoice.period_end ?? null,
          metadata,
        });
        if (event.type === 'invoice.payment_failed' && Number.isInteger(Number(metadata.seller_id))) {
          await notifySubscriptionIssue(Number(metadata.seller_id), 'past_due');
        }
      }
      return;
    }
    default:
      return;
  }
};

router.post('/', express.raw({ type: 'application/json', limit: '1mb' }), async (req: Request, res: Response) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers['stripe-signature'];
  if (!secret || !signature) return res.status(400).json({ error: 'Missing webhook configuration or signature' });

  let event: StripeEvent;
  try {
    event = getStripe().webhooks.constructEvent(req.body, signature as string, secret);
  } catch {
    return res.status(400).json({ error: 'Invalid signature' });
  }

  // Claim the event first with a unique insert, so two simultaneous deliveries cannot both run it.
  // On a handler failure the claim is released so Stripe's retry is processed again.
  let claimed = false;
  try {
    const claim = await client.query(
      `INSERT INTO stripe_events (event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id`,
      [event.id, event.type]);
    if (!claim.rowCount) return res.status(200).json({ received: true, duplicate: true });
    claimed = true;
    await handle(event);
    res.status(200).json({ received: true });
  } catch (err) {
    if (claimed) await client.query(`DELETE FROM stripe_events WHERE event_id = $1`, [event.id]).catch(() => {});
    console.error(`Webhook ${event.type} (${event.id}) failed`, err);
    res.status(500).json({ error: 'Webhook handler failed' });
  }
});

export default router;
