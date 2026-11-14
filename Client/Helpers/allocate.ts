/**
 * Showing a checkout or an order in another currency without the numbers contradicting each other.
 *
 * Converting every figure on its own rounds each one, so "subtotal + shipping + tax" can differ from the total by a
 * cent. Here the figures are shared out in whole minor units (cents, or yen) so the rows add up *exactly* to the total
 * that is charged: the total comes first (the base amount due, converted once, which is what Stripe is asked for) and
 * the rounding remainder is handed to the figures that were rounded furthest. In the store's own currency nothing
 * changes.
 */
export interface Ctx { code: string; rate: number; decimals: 0 | 2; /** The exact amount charged, in minor units, when known (an order's saved charge). */ targetMinor?: number }
export interface Pricing { subtotal: number; shipping: number; codFee: number; tax: number; discount: number; giftCard: number; storeCredit: number; pointsDiscount: number; total: number; due: number }

const cents = (n: number) => Math.round(Number(n) * 100);
const exactMinor = (baseCents: number, c: Ctx) => (c.decimals === 2 ? baseCents * c.rate : (baseCents * c.rate) / 100);
const unitsOf = (minor: number, c: Ctx) => (c.decimals === 2 ? minor / 100 : minor);

/** The context an existing order was paid in (its own currency and rate), or null for the store's currency / orders from before currencies. */
export const orderCtx = (code: string | null | undefined, rate: string | number | null | undefined, chargeMinor?: string | number | null, baseCode = (process.env.NEXT_PUBLIC_CURRENCY || 'USD').toUpperCase()): Ctx | null => {
  const c = (code ?? '').trim().toUpperCase();
  if (!c || c === baseCode || !rate) return null;
  return { code: c, rate: Number(rate), decimals: c === 'JPY' ? 0 : 2, ...(chargeMinor !== null && chargeMinor !== undefined && chargeMinor !== '' ? { targetMinor: Number(chargeMinor) } : {}) };
};

/**
 * Rounds `parts` (store-currency amounts, signed) into minor units that add up to `targetMinor` exactly, giving the
 * leftover one unit at a time to the parts whose rounding went furthest the other way. Zero parts stay zero.
 */
export const allocate = (parts: number[], targetMinor: number, c: Ctx): number[] => {
  const exact = parts.map(p => exactMinor(cents(p), c));
  const out = exact.map(e => Math.round(e));
  let left = targetMinor - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, off: e - out[i] })).filter(x => parts[x.i] !== 0 && cents(parts[x.i]) !== 0);
  if (order.length === 0) return out;
  order.sort((a, b) => (left > 0 ? b.off - a.off : a.off - b.off));
  for (let k = 0; left !== 0; k = (k + 1) % order.length) { const step = left > 0 ? 1 : -1; out[order[k].i] += step; left -= step; }
  return out;
};

/** Every row of a checkout summary in the context's currency, adding up exactly: subtotal + shipping + fee + tax − discount = total, total − gift card = due. */
export const presentPricing = (p: Pricing, c: Ctx | null): Pricing => {
  if (!c) return p;
  const target = c.targetMinor ?? Math.round(exactMinor(cents(p.due), c));
  const creditIn = Number(p.storeCredit ?? 0);
  const pointsIn = Number(p.pointsDiscount ?? 0);
  const [subtotal, shipping, codFee, tax, discount, points, gift, credit] = allocate([p.subtotal, p.shipping, p.codFee, p.tax, -p.discount, -pointsIn, -p.giftCard, -creditIn], target, c);
  const total = subtotal + shipping + codFee + tax + discount + points;
  return { subtotal: unitsOf(subtotal, c), shipping: unitsOf(shipping, c), codFee: unitsOf(codFee, c), tax: unitsOf(tax, c), discount: unitsOf(-discount, c), pointsDiscount: unitsOf(-points, c), giftCard: unitsOf(-gift, c), storeCredit: unitsOf(-credit, c), total: unitsOf(total, c), due: unitsOf(total + gift + credit, c) };
};

/** Line totals that add up to a subtotal already shown (in the context's units). */
export const presentLines = (lines: number[], shownSubtotal: number, c: Ctx | null): number[] => {
  if (!c) return lines;
  const target = c.decimals === 2 ? Math.round(shownSubtotal * 100) : Math.round(shownSubtotal);
  return allocate(lines, target, c).map(m => unitsOf(m, c));
};

/** One store-currency amount converted once, rounded to the currency's smallest unit (in the currency's units). */
export const convertOnce = (amount: number, c: Ctx | null): number => (c ? unitsOf(Math.round(exactMinor(cents(amount), c)), c) : amount);
