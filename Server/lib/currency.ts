import { client } from '../data/DB';
import { getConfig } from './config';
import { CheckoutError } from './errors';

/**
 * Multiple currencies. Prices, discounts, seller earnings and payouts are all kept in the store's base currency (CURRENCY).
 * A customer may *see* prices, and *pay by card*, in another enabled currency: the charge is the base amount times the
 * rate, in that currency's smallest unit, and Stripe settles it to the store. The rate used is saved with the payment so
 * refunds are worked out in the currency the customer actually paid in.
 */
export interface Currency { code: string; name: string; rate: number; decimals: 0 | 2; enabled: boolean; updated_at: Date; source: string }
/** A currency as customers meet it: the rate already includes the store's conversion markup. */
export interface Presentment { code: string; name: string; rate: number; decimals: 0 | 2; base: boolean }

export const baseCode = (): string => getConfig().currency.toUpperCase();

const toCurrency = (r: Record<string, unknown>): Currency => ({ code: String(r.code).trim(), name: String(r.name), rate: Number(r.rate), decimals: Number(r.decimals) as 0 | 2, enabled: !!r.enabled, updated_at: r.updated_at as Date, source: String(r.source) });

/** The base currency always exists, always has rate 1 and is always on. */
export const ensureBaseCurrency = async (): Promise<void> => {
  const code = baseCode();
  await client.query(
    `INSERT INTO currencies (code, name, rate, decimals, enabled) VALUES ($1::char(3), $1::text, 1, $2, true)
     ON CONFLICT (code) DO UPDATE SET rate = 1, enabled = true`, [code, code === 'JPY' ? 0 : 2]);
};

export const allCurrencies = async (): Promise<Currency[]> => {
  await ensureBaseCurrency();
  return (await client.query(`SELECT * FROM currencies ORDER BY (code = $1::char(3)) DESC, code`, [baseCode()])).rows.map(toCurrency);
};

const presentment = (c: Currency): Presentment => {
  const isBase = c.code === baseCode();
  const markup = getConfig().fxMarkupPercent;
  return { code: c.code, name: c.name, decimals: c.decimals, base: isBase, rate: isBase ? 1 : Number((c.rate * (1 + markup / 100)).toPrecision(10)) };
};

/** What the storefront offers: the base currency first, then every enabled one. */
export const enabledCurrencies = async (): Promise<Presentment[]> => (await allCurrencies()).filter(c => c.enabled).map(presentment);

/** The currency a customer asked to pay in (blank = the base). Unknown or switched-off ones are refused rather than guessed. */
export const resolveCurrency = async (code?: string | null): Promise<Presentment> => {
  const want = (code ?? '').trim().toUpperCase();
  const list = await enabledCurrencies();
  if (!want) return list.find(c => c.base) as Presentment;
  const found = list.find(c => c.code === want);
  if (!found) throw new CheckoutError('INVALID', 'That currency is not available. Choose another.');
  return found;
};

/** The amount in the currency's smallest unit (cents, or whole yen) for an amount of base-currency cents. */
export const chargeMinor = (baseCents: number, cur: { rate: number; decimals: 0 | 2 }): number =>
  cur.decimals === 2 ? Math.round(baseCents * cur.rate) : Math.round((baseCents * cur.rate) / 100);

export const minorToUnits = (minor: number, decimals: 0 | 2): number => (decimals === 2 ? minor / 100 : minor);

export const formatIn = (units: number, code: string): string => {
  try { return new Intl.NumberFormat(process.env.LOCALE || 'en-US', { style: 'currency', currency: code }).format(units); } catch { return `${code} ${units.toFixed(2)}`; }
};

// ---------------------------------------------------------------- rates

export interface RateUpdate { rate?: number; enabled?: boolean; name?: string; decimals?: 0 | 2 }

export const updateCurrency = async (code: string, u: RateUpdate): Promise<Currency> => {
  const c = code.trim().toUpperCase();
  if (c === baseCode()) throw new CheckoutError('INVALID', 'The store’s own currency always stays on, at a rate of 1.');
  const cur = (await client.query(`SELECT * FROM currencies WHERE code = $1`, [c])).rows[0];
  if (!cur) throw new CheckoutError('NOT_FOUND', 'Currency not found');
  const r = await client.query(
    `UPDATE currencies SET rate = COALESCE($2, rate), enabled = COALESCE($3, enabled), name = COALESCE($4, name), decimals = COALESCE($5, decimals),
            updated_at = CASE WHEN $2::numeric IS NULL THEN updated_at ELSE now() END, source = CASE WHEN $2::numeric IS NULL THEN source ELSE 'manual' END
     WHERE code = $1 RETURNING *`, [c, u.rate ?? null, u.enabled ?? null, u.name ?? null, u.decimals ?? null]);
  return toCurrency(r.rows[0]);
};

/** Adds a currency the seed list does not have. */
export const addCurrency = async (code: string, name: string, rate: number, decimals: 0 | 2): Promise<void> => {
  try { await client.query(`INSERT INTO currencies (code, name, rate, decimals) VALUES ($1,$2,$3,$4)`, [code.toUpperCase(), name, rate, decimals]); }
  catch (err: any) { if (err.code === '23505') throw new CheckoutError('INVALID', 'That currency is already in the list.'); throw err; }
};

const DEFAULT_RATES_URL = 'https://api.frankfurter.dev/v1/latest?base={BASE}';

/**
 * Pulls current rates from FX_RATES_URL ("{BASE}" is replaced by the base currency; the answer must look like
 * `{ "rates": { "EUR": 0.92, ... } }`) and updates the currencies that are already in the list. Rates an admin set by
 * hand are overwritten too: switch a currency's rate back by editing it. Returns how many changed.
 */
export const refreshRates = async (fetchFn: typeof fetch = fetch): Promise<{ updated: number; codes: string[] }> => {
  const url = (process.env.FX_RATES_URL || DEFAULT_RATES_URL).replace('{BASE}', baseCode());
  const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new CheckoutError('INVALID_STATE', `The rates service answered ${res.status}.`);
  const body = (await res.json()) as { rates?: Record<string, number> };
  if (!body?.rates || typeof body.rates !== 'object') throw new CheckoutError('INVALID_STATE', 'The rates service sent something unexpected.');
  const codes: string[] = [];
  for (const [code, rate] of Object.entries(body.rates)) {
    if (!/^[A-Z]{3}$/.test(code) || code === baseCode() || !(typeof rate === 'number' && rate > 0 && Number.isFinite(rate))) continue;
    // A rate that jumps by more than 25% in one refresh is far more likely a bad feed than a real move: keep the old one.
    const prev = Number((await client.query(`SELECT rate FROM currencies WHERE code = $1`, [code])).rows[0]?.rate);
    if (prev > 0 && Math.abs(rate - prev) / prev > 0.25) { console.error(`[currency]: ignored a suspicious ${code} rate (${prev} -> ${rate})`); continue; }
    const r = await client.query(`UPDATE currencies SET rate = $2, updated_at = now(), source = 'auto' WHERE code = $1`, [code, rate]);
    if (r.rowCount) codes.push(code);
  }
  return { updated: codes.length, codes };
};
