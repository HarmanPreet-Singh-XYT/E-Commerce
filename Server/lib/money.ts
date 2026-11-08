import { getConfig } from './config';

/**
 * Formats an amount in the store's currency (CURRENCY, default usd) using the
 * LOCALE setting (default en-US), e.g. CURRENCY=eur LOCALE=de-DE gives "12,50 €".
 * Used by every email, invoice and admin figure so they all agree.
 */
export const formatMoney = (amount: number | string): string => {
  const { currency } = getConfig();
  try {
    return new Intl.NumberFormat(process.env.LOCALE || 'en-US', { style: 'currency', currency: currency.toUpperCase() }).format(Number(amount));
  } catch {
    return `${currency.toUpperCase()} ${Number(amount).toFixed(2)}`; // unknown currency code: still readable
  }
};
