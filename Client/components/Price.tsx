"use client"
import { useEffect, useSyncExternalStore } from 'react';
import { fetchCurrencies } from '@/app/api/currencies';
import { money } from '@/components/Admin/format';
import { getState, initCurrency, subscribe } from '@/Helpers/currencyStore';

/** A price for server-rendered pages: the store's currency at first, then the shopper's once their currency is known. */
export default function Price({ value }: { value: number | string }) {
  useSyncExternalStore(subscribe, getState, getState); // re-render when the currency changes
  useEffect(() => { void initCurrency(fetchCurrencies); }, []);
  return <>{money(value)}</>;
}
