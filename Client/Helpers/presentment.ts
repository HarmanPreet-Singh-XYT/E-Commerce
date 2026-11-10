import { displayed } from './currencyStore';
import { baseMoney } from '@/components/Admin/format';
import type { Ctx } from './allocate';
export * from './allocate';

/** The display currency's context, or null while prices show in the store's own currency. */
export const displayCtx = (): Ctx | null => { const d = displayed(); return d ? { code: d.code, rate: d.rate, decimals: d.decimals } : null; };

/** Formats a figure produced above: in the context's currency, or the store's own when there is none. */
export const formatCtx = (units: number | string, c: Ctx | null): string => {
  if (!c) return baseMoney(units);
  const loc = process.env.NEXT_PUBLIC_LOCALE || (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  try { return new Intl.NumberFormat(loc, { style: 'currency', currency: c.code }).format(Number(units)); } catch { return `${c.code} ${Number(units).toFixed(2)}`; }
};
