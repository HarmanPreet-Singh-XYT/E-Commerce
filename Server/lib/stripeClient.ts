import Stripe from 'stripe';

export type StripeClient = Stripe.Stripe;
export type StripeEvent = ReturnType<StripeClient['webhooks']['constructEvent']>;
export type PaymentIntent = Awaited<ReturnType<StripeClient['paymentIntents']['retrieve']>>;

let instance: StripeClient | undefined;

/** Lazily constructed so importing the app never needs a Stripe key (and tests can mock this module). */
export const getStripe = (): StripeClient => (instance ??= new Stripe(process.env.STRIPE_SECRET_KEY as string));
