import { afterEach, describe, expect, it } from 'vitest';
import { computePricing } from '../lib/pricing';

afterEach(() => {
  delete process.env.FREE_SHIPPING_THRESHOLD;
  delete process.env.TAX_RATE_PERCENT;
  delete process.env.SHIPPING_FLAT;
  delete process.env.COD_FEE;
});

describe('computePricing', () => {
  it('adds flat shipping to the subtotal', () => {
    expect(computePricing({ subtotal: 50 })).toMatchObject({ subtotal: 50, shipping: 5, codFee: 0, tax: 0, total: 55 });
  });

  it('adds the cash-on-delivery fee only for COD', () => {
    expect(computePricing({ subtotal: 50, cod: true }).total).toBe(70);
    expect(computePricing({ subtotal: 50, cod: false }).total).toBe(55);
  });

  it('applies the discount before shipping, and never discounts below zero', () => {
    expect(computePricing({ subtotal: 50, discount: 10 }).total).toBe(45);
    const p = computePricing({ subtotal: 20, discount: 999 });
    expect(p.discount).toBe(20);
    expect(p.total).toBe(5);
  });

  it('waives shipping at the free-shipping threshold, measured after discounts', () => {
    process.env.FREE_SHIPPING_THRESHOLD = '100';
    expect(computePricing({ subtotal: 100 }).shipping).toBe(0);
    expect(computePricing({ subtotal: 99.99 }).shipping).toBe(5);
    expect(computePricing({ subtotal: 105, discount: 10 }).shipping).toBe(5);
  });

  it('waives shipping for free-shipping coupons', () => {
    expect(computePricing({ subtotal: 10, freeShipping: true }).shipping).toBe(0);
  });

  it('computes tax on the discounted subtotal, excluding shipping', () => {
    process.env.TAX_RATE_PERCENT = '10';
    const p = computePricing({ subtotal: 100, discount: 20 });
    expect(p.tax).toBe(8);
    expect(p.total).toBe(80 + 5 + 8);
  });

  it('is exact in cents (no floating point drift)', () => {
    process.env.TAX_RATE_PERCENT = '8.25';
    const p = computePricing({ subtotal: 19.99 });
    expect(p.tax).toBe(1.65);
    expect(p.total).toBe(26.64);
  });
});
