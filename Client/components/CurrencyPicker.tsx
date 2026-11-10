"use client"
import { useSyncExternalStore } from 'react';
import { getState, selectCurrency, subscribe } from '@/Helpers/currencyStore';

/** "USD ▾": switches the currency prices are shown (and card payments are charged) in. Hidden while the store offers only one. */
export default function CurrencyPicker({ className = '' }: { className?: string }) {
  const st = useSyncExternalStore(subscribe, getState, getState);
  if (st.list.length < 2) return null;
  return (
    <label className={`flex items-center gap-1 text-sm text-gray-700 ${className}`}>
      <span className="sr-only">Currency</span>
      <select aria-label="Currency" value={st.selected?.code ?? st.base} onChange={e => selectCurrency(e.target.value)} className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm">
        {st.list.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
      </select>
    </label>
  );
}
