// Pure helpers with no "use client" so both server and client components can call them.
// The store currency comes from NEXT_PUBLIC_CURRENCY / NEXT_PUBLIC_LOCALE (default USD, en-US) and should
// match the API's CURRENCY / LOCALE settings.
export const money = (n: number | string) => {
  const currency = (process.env.NEXT_PUBLIC_CURRENCY || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(process.env.NEXT_PUBLIC_LOCALE || 'en-US', { style: 'currency', currency }).format(Number(n));
  } catch {
    return `${currency} ${Number(n).toFixed(2)}`;
  }
};
export const when = (d: string) => new Date(d).toLocaleString();

/** Whole-number percentage saved when something sells at `sale` instead of `list`; 0 if it isn't actually cheaper. */
export const percentOff = (list: number | string, sale: number | string) => {
  const l = Number(list), c = Number(sale);
  return l > 0 && c < l ? Math.round((1 - c / l) * 100) : 0;
};
