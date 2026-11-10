"use client"
import { Fragment, useEffect, useSyncExternalStore } from 'react';
import { fetchCurrencies } from '@/app/api/currencies';
import { getState, initCurrency, subscribe } from '@/Helpers/currencyStore';

/**
 * Prices are formatted by plain functions during render, so when the shopper picks another currency the parts of the page
 * that show prices are remounted (checkout then starts its payment again, in the new currency).
 * The key only changes when the *displayed* currency does (the store's own currency counts as none), so merely loading the
 * list never remounts anything.
 */
const keyOf = (st: ReturnType<typeof getState>) => (st.selected && !st.selected.base ? st.selected.code : 'base');

/** Loads the store's currencies once. Wrap price-bearing content in <CurrencyBoundary>, or use this to wrap a whole page. */
export default function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const st = useSyncExternalStore(subscribe, getState, getState);
  useEffect(() => { void initCurrency(fetchCurrencies); }, []);
  return <Fragment key={keyOf(st)}>{children}</Fragment>;
}

/** Remounts its children when the displayed currency changes, so the prices inside re-format. The picker itself stays outside it. */
export function CurrencyBoundary({ children }: { children: React.ReactNode }) {
  const st = useSyncExternalStore(subscribe, getState, getState);
  return <Fragment key={keyOf(st)}>{children}</Fragment>;
}

/** Loads the currencies without remounting anything (the page uses <CurrencyBoundary> for that). */
export function CurrencyInit() {
  useEffect(() => { void initCurrency(fetchCurrencies); }, []);
  return null;
}
