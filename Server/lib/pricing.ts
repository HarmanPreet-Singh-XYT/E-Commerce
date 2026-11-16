import { getConfig } from './config';
import type { ShippingRule } from './shipping';
import type { TaxBreakdownRow, TaxClass, TaxRate } from './tax';
import { taxFor } from './tax';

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
  /** Paid by store credit. */
  storeCredit: number;
  /** Discount from loyalty points (already inside total). */
  pointsDiscount: number;
  /** What is left to pay by card / on delivery (equals total when no gift card or credit is used). */
  due: number;
  /** The tax split by rate, for the invoice. Empty when no tax was charged. */
  taxBreakdown: TaxBreakdownRow[];
}

/** Stripe refuses card charges below this, so a gift card must never leave a smaller remainder. */
export const MIN_CARD_CHARGE_CENTS = 50;

/** Rates resolved for the destination; absent, the store's configured percentages apply to every class. */
const ownRates = (cfg: ReturnType<typeof getConfig>): Map<TaxClass, TaxRate> => new Map(
  (['standard', 'reduced', 'zero', 'exempt'] as TaxClass[]).map(c => [c, {
    taxClass: c,
    ratePercent: c === 'zero' || c === 'exempt' ? 0 : c === 'reduced' ? cfg.taxReducedPercent : cfg.taxRatePercent,
    label: 'Tax',
    fromTable: false,
  }]));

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
  taxLines?: { taxClass: 'standard' | 'reduced' | 'zero' | 'exempt'; subtotal: number }[];
  /** Balance of a gift card being applied. */
  giftBalance?: number;
  /** The gift card is the whole payment (no card or cash). */
  giftOnly?: boolean;
  /** Store credit available to this customer. */
  creditBalance?: number;
  /** The most of the order (percent) that store credit may cover. */
  creditMaxPercent?: number;
  /** Value of loyalty points applied as a discount (currency units). */
  pointsDiscount?: number;
  /**
   * Rates resolved for the destination (see lib/tax). Absent, the store's configured
   * percentages are used, which is what a single-jurisdiction store has always done.
   */
  taxRates?: Map<TaxClass, TaxRate>;
}): Pricing => {
  const cfg = getConfig();
  const subtotal = toCents(opts.subtotal);
  const discount = Math.min(toCents(opts.discount ?? 0), subtotal);
  const pointsDiscount = Math.min(toCents(opts.pointsDiscount ?? 0), subtotal - discount);
  const taxable = subtotal - discount - pointsDiscount;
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
  const taxed = taxFor(opts.taxLines, fromCents(taxable), fromCents(subtotal), opts.taxRates ?? ownRates(cfg));
  const tax = toCents(taxed.total);
  const total = taxable + shipping + codFee + tax;
  let gift = opts.giftBalance && opts.giftBalance > 0 ? Math.min(toCents(opts.giftBalance), total) : 0;
  const left = total - gift;
  if (!opts.giftOnly && !opts.cod && left > 0 && left < MIN_CARD_CHARGE_CENTS) gift = Math.max(0, total - MIN_CARD_CHARGE_CENTS);
  // Store credit is a payment, not a discount: tax and seller earnings stay based on the full price.
  let credit = 0;
  if (!opts.giftOnly && opts.creditBalance && opts.creditBalance > 0) {
    const maxPercent = Math.max(0, Math.min(100, opts.creditMaxPercent ?? 0));
    const cap = Math.floor((total * maxPercent) / 100);
    // Leave something to collect: at least the card minimum, or $1 on a cash order.
    const minLeft = opts.cod ? 100 : MIN_CARD_CHARGE_CENTS;
    credit = Math.min(toCents(opts.creditBalance), cap, Math.max(0, total - gift - minLeft));
  }
  return {
    giftCard: fromCents(gift),
    storeCredit: fromCents(credit),
    pointsDiscount: fromCents(pointsDiscount),
    due: fromCents(total - gift - credit),
    subtotal: fromCents(subtotal),
    discount: fromCents(discount),
    shipping: fromCents(shipping),
    codFee: fromCents(codFee),
    tax: fromCents(tax),
    total: fromCents(total),
    taxBreakdown: taxed.rows,
  };
};
