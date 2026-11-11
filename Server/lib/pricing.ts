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

const taxOf = (taxable: number, subtotal: number, lines: { taxClass: string; subtotal: number }[] | undefined, cfg: ReturnType<typeof getConfig>): number => {
  if (!lines?.length || subtotal <= 0) return Math.round((taxable * cfg.taxRatePercent) / 100);
  const rate = (c: string) => (c === 'zero' ? 0 : c === 'reduced' ? cfg.taxReducedPercent : cfg.taxRatePercent);
  const byClass = new Map<string, number>();
  for (const l of lines) byClass.set(l.taxClass, (byClass.get(l.taxClass) ?? 0) + toCents(l.subtotal));
  return Math.round([...byClass].reduce((sum, [c, cents]) => sum + (cents * taxable / subtotal) * rate(c) / 100, 0));
};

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
  /**
   * The basket split into parcels that carry their own shipping fee (a seller with their own rate). Subtotals are in
   * currency units and must add up to `subtotal`. Parcels without an `override` are charged as one: the destination's
   * rate. Absent, the whole basket is one parcel.
   */
  parcels?: { subtotal: number; override?: ShippingRule }[];
  /**
   * What the basket is made of by tax class (currency units, adding up to `subtotal`). Absent, everything is "standard".
   * The discount is shared out in proportion, so a coupon lowers each class's tax by its share.
   */
  taxLines?: { taxClass: 'standard' | 'reduced' | 'zero'; subtotal: number }[];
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
  const parcels = opts.parcels?.length ? opts.parcels : [{ subtotal: opts.subtotal }];
  let discountLeft = discount;
  const shipping = parcels.reduce((sum, parcel, i) => {
    const cents = i === parcels.length - 1 ? subtotal - parcels.slice(0, i).reduce((n, x) => n + toCents(x.subtotal), 0) : toCents(parcel.subtotal);
    // The discount is shared out in proportion, so one seller's free-shipping threshold is judged on what their goods really cost.
    const share = i === parcels.length - 1 ? discountLeft : subtotal > 0 ? Math.floor((discount * cents) / subtotal) : 0;
    discountLeft -= share;
    const rate = parcel.override?.rate ?? flat;
    const over = parcel.override ? parcel.override.freeOver : freeOver;
    return opts.freeShipping || fromCents(cents - share) >= over ? sum : sum + toCents(rate);
  }, 0);
  const codFee = opts.cod ? toCents(cfg.codFee) : 0;
  const tax = taxOf(taxable, subtotal, opts.taxLines, cfg);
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
