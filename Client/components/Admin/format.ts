import { displayed } from '@/Helpers/currencyStore';

// Pure helpers with no "use client" so both server and client components can call them.
// The store currency comes from NEXT_PUBLIC_CURRENCY / NEXT_PUBLIC_LOCALE (default USD, en-US) and should
// match the API's CURRENCY / LOCALE settings.
const BASE = () => (process.env.NEXT_PUBLIC_CURRENCY || 'USD').toUpperCase();
const locale = () => process.env.NEXT_PUBLIC_LOCALE || (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

const fmt = (n: number | string, currency: string, loc: string) => {
  try {
    return new Intl.NumberFormat(loc, { style: 'currency', currency }).format(Number(n));
  } catch {
    return `${currency} ${Number(n).toFixed(2)}`;
  }
};

/** An amount in the store's own currency: for the admin and seller screens and anything that is the store's own accounting. */
export const baseMoney = (n: number | string) => fmt(n, BASE(), process.env.NEXT_PUBLIC_LOCALE || 'en-US');

/** A store-currency amount as the shopper sees it: converted when they chose another currency (see Helpers/currencyStore). */
export const money = (n: number | string) => {
  const d = displayed();
  return d ? fmt(Number(n) * d.rate, d.code, locale()) : baseMoney(n);
};

/**
 * A gift card is worth a fixed amount of the store's own currency, so that is what is shown ("$50.00"); in another currency
 * the converted figure follows as a hint, because it moves with the exchange rate.
 */
export const moneyWithBase = (n: number | string) => {
  const d = displayed();
  return d ? `${baseMoney(n)} (≈ ${money(n)})` : baseMoney(n);
};
/** "≈ €46.00" in the shopper's currency, or null while they see the store's own. */
export const approxMoney = (n: number | string) => (displayed() ? `≈ ${money(n)}` : null);

/** An amount as it was charged on an order: in the currency and at the rate that order was placed with. */
export const moneyAt = (n: number | string, code?: string | null, rate?: number | string | null) => {
  const c = (code ?? '').trim().toUpperCase();
  if (!c || c === BASE() || !rate) return baseMoney(n);
  return fmt(Number(n) * Number(rate), c, locale());
};

/** The database stores UTC. A timestamp that arrives without a zone ("2026-11-16 04:22:35") is read as UTC, not as the browser's own time, so every screen shows the same moment. */
export const when = (d: string) => {
  const zoneless = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(d);
  return new Date(zoneless ? `${d.replace(' ', 'T')}Z` : d).toLocaleString();
};

/** Whole-number percentage saved when something sells at `sale` instead of `list`; 0 if it isn't actually cheaper. */
export const percentOff = (list: number | string, sale: number | string) => {
  const l = Number(list), c = Number(sale);
  return l > 0 && c < l ? Math.round((1 - c / l) * 100) : 0;
};
