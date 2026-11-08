import { getConfig } from './config';
import type { ShippingRule } from './shipping';

export const toCents = (v: number | string): number => Math.round(Number(v) * 100);
export const fromCents = (c: number): number => c / 100;

export interface Pricing {
  subtotal: number;
  discount: number;
  shipping: number;
  codFee: number;
  tax: number;
  total: number;
  /** Paid by gift card. */
  giftCard: number;
  /** What is left to pay by card / on delivery (equals total when no gift card is used). */
  due: number;
}

/** Stripe refuses card charges below this, so a gift card must never leave a smaller remainder. */
export const MIN_CARD_CHARGE_CENTS = 50;

/**
 * Single source of truth for what a checkout costs. Everything that quotes,
 * charges or records a total goes through here, so the PaymentIntent amount
 * and the stored order total can never drift apart. Works in integer cents.
 */
export const computePricing = (opts: {
  subtotal: number;
  discount?: number;
  freeShipping?: boolean;
  cod?: boolean;
  /** Destination-specific shipping; falls back to the environment settings when absent. */
  shippingRule?: ShippingRule;
  /** Balance of a gift card being applied. */
  giftBalance?: number;
  /** The gift card is the whole payment (no card or cash). */
  giftOnly?: boolean;
}): Pricing => {
  const cfg = getConfig();
  const subtotal = toCents(opts.subtotal);
  const discount = Math.min(toCents(opts.discount ?? 0), subtotal);
  const taxable = subtotal - discount;
  const flat = opts.shippingRule?.rate ?? cfg.shippingFlat;
  const freeOver = opts.shippingRule?.freeOver ?? cfg.freeShippingThreshold;
  const freeShip = opts.freeShipping || fromCents(taxable) >= freeOver;
  const shipping = freeShip ? 0 : toCents(flat);
  const codFee = opts.cod ? toCents(cfg.codFee) : 0;
  const tax = Math.round((taxable * cfg.taxRatePercent) / 100);
  const total = taxable + shipping + codFee + tax;
  let gift = opts.giftBalance && opts.giftBalance > 0 ? Math.min(toCents(opts.giftBalance), total) : 0;
  const left = total - gift;
  if (!opts.giftOnly && !opts.cod && left > 0 && left < MIN_CARD_CHARGE_CENTS) gift = Math.max(0, total - MIN_CARD_CHARGE_CENTS);
  return {
    giftCard: fromCents(gift),
    due: fromCents(total - gift),
    subtotal: fromCents(subtotal),
    discount: fromCents(discount),
    shipping: fromCents(shipping),
    codFee: fromCents(codFee),
    tax: fromCents(tax),
    total: fromCents(total),
  };
};
