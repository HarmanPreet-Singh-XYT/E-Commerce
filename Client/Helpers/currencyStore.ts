/**
 * The currency this visitor sees prices in. Prices are stored and calculated in the store's own currency; for another one
 * the number is multiplied by that currency's rate (which already includes the store's conversion markup) and formatted.
 * What matters for payment is decided again on the server when an order or payment is made: this is display and intent.
 *
 * Plain module (no "use client") so server components can import money() too: on the server nothing ever changes it, so it
 * always reads "the store's own currency". Lives outside React so plain functions (money()) can read it; components that must change with it listen through
 * useSyncExternalStore (see components/Price.tsx) or are remounted by CurrencyProvider.
 */
export interface Cur { code: string; name: string; rate: number; decimals: 0 | 2; base: boolean }
interface State { base: string; list: Cur[]; selected: Cur | null; ready: boolean }

const KEY = 'currency.v1';
let state: State = { base: '', list: [], selected: null, ready: false };
const listeners = new Set<() => void>();
const emit = () => { state = { ...state }; listeners.forEach(l => l()); };

export const getState = (): State => state;
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** The non-base currency being displayed, or null when prices show in the store's own currency. */
export const displayed = (): Cur | null => (state.selected && !state.selected.base ? state.selected : null);

const REGION_CURRENCY: Record<string, string> = {
  US: 'USD', CA: 'CAD', GB: 'GBP', AU: 'AUD', NZ: 'NZD', JP: 'JPY', IN: 'INR', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', SG: 'SGD', HK: 'HKD', MX: 'MXN', BR: 'BRL', ZA: 'ZAR', AE: 'AED', PL: 'PLN',
  ...Object.fromEntries('AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ').map(c => [c, 'EUR'])),
};
const readSaved = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
const writeSaved = (code: string | null) => { try { if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch { /* the choice just is not remembered */ } };

/** The currency a visitor's browser language suggests, if the store offers it. */
const guess = (list: Cur[]): Cur | null => {
  try {
    for (const lang of navigator.languages ?? [navigator.language]) {
      const region = lang.split('-')[1]?.toUpperCase();
      const code = region ? REGION_CURRENCY[region] : undefined;
      const found = code ? list.find(c => c.code === code) : undefined;
      if (found) return found;
    }
  } catch { /* no navigator */ }
  return null;
};

let started = false;
/** Loads the store's currencies and picks this visitor's: their saved choice, else the one their language suggests, else the store's own. */
export const initCurrency = async (load: () => Promise<{ base: string; currencies: Cur[] } | null>): Promise<void> => {
  if (started || typeof window === 'undefined') return;
  started = true;
  const data = await load();
  if (!data || data.currencies.length === 0) { state = { ...state, ready: true }; emit(); return; }
  const list = data.currencies;
  const saved = readSaved();
  const pick = list.find(c => c.code === saved) ?? (saved === null ? guess(list) : null) ?? list.find(c => c.base) ?? null;
  state = { base: data.base, list, selected: pick, ready: true };
  emit();
};

export const selectCurrency = (code: string) => {
  const c = state.list.find(x => x.code === code);
  if (!c) return;
  writeSaved(c.code);
  state = { ...state, selected: c };
  emit();
};

export const selectedCode = (): string | undefined => displayed()?.code;
