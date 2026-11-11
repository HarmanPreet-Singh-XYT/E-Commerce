import { client } from '../data/DB';

/**
 * Commerce settings, read at call time so tests (and ops) can change env
 * without restarting module state. A value saved from the admin panel
 * (settings table) wins over the environment variable, which wins over the default.
 */
const num = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Admin-editable keys and the environment variable each falls back to. */
export const SETTINGS = {
  shippingFlat: 'SHIPPING_FLAT',
  freeShippingThreshold: 'FREE_SHIPPING_THRESHOLD',
  codFee: 'COD_FEE',
  taxRatePercent: 'TAX_RATE_PERCENT',
  taxReducedPercent: 'TAX_RATE_REDUCED_PERCENT',
  returnWindowDays: 'RETURN_WINDOW_DAYS',
  lowStockThreshold: 'LOW_STOCK_THRESHOLD',
  deliveryDays: 'DELIVERY_DAYS',
  commissionPercent: 'COMMISSION_PERCENT',
  fxMarkupPercent: 'FX_MARKUP_PERCENT',
} as const;
export type SettingKey = keyof typeof SETTINGS;

let overrides = new Map<string, string>();

/** Reads saved settings into memory (config is read synchronously all over the checkout code). */
export const loadSettings = async (): Promise<void> => {
  const { rows } = await client.query(`SELECT key, value FROM settings`);
  overrides = new Map(rows.map(r => [r.key as string, r.value as string]));
};
export const setOverride = (key: string, value: string | null) => { if (value === null) overrides.delete(key); else overrides.set(key, value); };
export const clearOverrides = () => { overrides = new Map(); };
export const hasOverride = (key: string) => overrides.has(key);

const raw = (key: SettingKey): string | undefined => (overrides.has(key) ? overrides.get(key) : process.env[SETTINGS[key]]);

export const getConfig = () => ({
  currency: (process.env.CURRENCY || 'usd').toLowerCase(),
  shippingFlat: num(raw('shippingFlat'), 5),
  /** Orders at or above this (after discounts) ship free. Unset (or saved blank) = never. */
  freeShippingThreshold: raw('freeShippingThreshold') ? num(raw('freeShippingThreshold'), Infinity) : Infinity,
  codFee: num(raw('codFee'), 15),
  /** Percentage, e.g. 8.5 for 8.5%. */
  taxRatePercent: num(raw('taxRatePercent'), 0),
  /** Rate for products in the "reduced" tax class ("zero" is always 0). */
  taxReducedPercent: num(raw('taxReducedPercent'), 0),
  returnWindowDays: num(raw('returnWindowDays'), 30),
  lowStockThreshold: num(raw('lowStockThreshold'), 10),
  deliveryDays: num(raw('deliveryDays'), 5),
  /** Share of each seller item's price the store keeps (a seller can have their own rate). */
  commissionPercent: num(raw('commissionPercent'), 10),
  /** Added on top of the exchange rate when pricing in another currency, to cover the card network's conversion cost. */
  fxMarkupPercent: num(raw('fxMarkupPercent'), 0),
});
