import { describe, expect, it } from 'vitest';
import { allocate, orderCtx, presentLines, presentPricing, type Ctx, type Pricing } from '../../Client/Helpers/allocate';

const eur = (over: Partial<Ctx> = {}): Ctx => ({ code: 'EUR', rate: 0.918, decimals: 2, ...over });
const base = (n: Partial<Pricing>): Pricing => ({ subtotal: 0, shipping: 0, codFee: 0, tax: 0, discount: 0, giftCard: 0, storeCredit: 0, pointsDiscount: 0, total: 0, due: 0, ...n });
const minor = (n: number) => Math.round(n * 100);

describe('showing a checkout in another currency', () => {
  it('adds up exactly: the rows sum to the total and the total less the gift card is what is charged', () => {
    let tight = 0;
    for (let i = 0; i < 2000; i++) {
      const rnd = (max: number) => Math.round(Math.random() * max * 100) / 100;
      const subtotal = rnd(500), shipping = rnd(20), codFee = Math.random() < 0.5 ? 15 : 0, tax = rnd(40), discount = Math.min(rnd(80), subtotal);
      const total = Math.round((subtotal + shipping + codFee + tax - discount) * 100) / 100;
      const giftCard = Math.random() < 0.3 ? Math.min(rnd(100), total) : 0;
      const due = Math.round((total - giftCard) * 100) / 100;
      const c = eur({ rate: 0.5 + Math.random() * 2 });
      const v = presentPricing(base({ subtotal, shipping, codFee, tax, discount, giftCard, total, due }), c);
      const sum = minor(v.subtotal) + minor(v.shipping) + minor(v.codFee) + minor(v.tax) - minor(v.discount);
      expect(sum).toBe(minor(v.total));                                  // the rows add up to the total shown
      expect(minor(v.total) - minor(v.giftCard)).toBe(minor(v.due));     // total - gift card = to pay
      expect(minor(v.due)).toBe(Math.round(minor(due) * c.rate));        // and that is exactly what the card is charged
      // each figure is within one minor unit of its own correctly rounded value
      for (const [shown, exact] of [[v.subtotal, subtotal], [v.shipping, shipping], [v.tax, tax], [v.discount, discount]] as const) {
        expect(Math.abs(minor(shown) - minor(exact) * c.rate)).toBeLessThanOrEqual(1.5);
      }
      tight++;
    }
    expect(tight).toBe(2000);
  });

  it('shows a case where plain rounding disagrees, and fixes it', () => {
    // 10.01 + 10.01 + 10.01 at 0.5 rounds each to 5.01 (15.03) but the total 30.03 * 0.5 = 15.015 -> 15.02
    const c = eur({ rate: 0.5 });
    const plain = [10.01, 10.01, 10.01].map(n => Math.round(minor(n) * 0.5));
    expect(plain.reduce((a, b) => a + b, 0)).not.toBe(Math.round(minor(30.03) * 0.5));
    const v = presentPricing(base({ subtotal: 10.01, shipping: 10.01, tax: 10.01, total: 30.03, due: 30.03 }), c);
    expect(minor(v.subtotal) + minor(v.shipping) + minor(v.tax)).toBe(minor(v.total));
    expect(minor(v.total)).toBe(1502);
  });

  it('uses whole units for yen', () => {
    const c: Ctx = { code: 'JPY', rate: 150, decimals: 0 };
    const v = presentPricing(base({ subtotal: 19.99, shipping: 5, tax: 1.5, total: 26.49, due: 26.49 }), c);
    expect(v.subtotal + v.shipping + v.tax).toBe(v.total);
    expect(v.total).toBe(Math.round(2649 * 150 / 100));
    expect(Number.isInteger(v.subtotal) && Number.isInteger(v.shipping) && Number.isInteger(v.tax)).toBe(true);
  });

  it('leaves the store currency alone, and keeps zero rows at zero', () => {
    const p = base({ subtotal: 12.34, shipping: 5, total: 17.34, due: 17.34 });
    expect(presentPricing(p, null)).toBe(p);
    const v = presentPricing(p, eur());
    expect(v.tax).toBe(0); expect(v.discount).toBe(0); expect(v.giftCard).toBe(0); expect(v.codFee).toBe(0);
  });

  it('honours the exact amount an order was charged', () => {
    const v = presentPricing(base({ subtotal: 42.5, shipping: 5, total: 47.5, due: 47.5 }), eur({ rate: 0.9, targetMinor: 4276 })); // charged one cent more than 4275
    expect(minor(v.due)).toBe(4276);
    expect(minor(v.subtotal) + minor(v.shipping)).toBe(4276);
  });

  it('shares line totals out so they add up to the subtotal shown', () => {
    const c = eur({ rate: 0.5 });
    const lines = [10.01, 10.01, 10.01];
    const shown = presentLines(lines, 15.02, c);
    expect(shown.map(minor).reduce((a, b) => a + b, 0)).toBe(1502);
    expect(shown.every(n => Math.abs(minor(n) - 501) <= 1)).toBe(true);
    expect(presentLines(lines, 30.03, null)).toBe(lines);
  });

  it('works out an order’s currency from what was saved, and ignores the store currency and old orders', () => {
    expect(orderCtx('EUR', '0.9', 4275, 'USD')).toEqual({ code: 'EUR', rate: 0.9, decimals: 2, targetMinor: 4275 });
    expect(orderCtx('JPY ', 150, '3750', 'USD')).toMatchObject({ decimals: 0, targetMinor: 3750 });
    expect(orderCtx('USD', 1, 3000, 'USD')).toBeNull();
    expect(orderCtx(null, null, null, 'USD')).toBeNull();
    expect(allocate([], 0, eur())).toEqual([]);
  });
});
