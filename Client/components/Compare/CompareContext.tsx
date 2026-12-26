"use client"
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { XMarkIcon } from '@heroicons/react/24/outline';

const KEY = 'compare_ids';
const MAX = 4;

type CompareCtx = {
  ids: number[];
  has: (id: number) => boolean;
  toggle: (id: number) => void;
  remove: (id: number) => void;
  clear: () => void;
  full: boolean;
};

const Ctx = createContext<CompareCtx | null>(null);

/** Up to four products the shopper wants to compare, kept in their browser. */
export function CompareProvider({ children }: { children: React.ReactNode }) {
  const [ids, setIds] = useState<number[]>([]);
  // Read after mount so the server-rendered markup and the first client render agree.
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (Array.isArray(raw)) setIds(raw.filter((n: unknown) => Number.isInteger(n) && (n as number) > 0).slice(0, MAX));
    } catch { /* ignore a corrupt value */ }
  }, []);
  const persist = useCallback((next: number[]) => {
    setIds(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }, []);
  const toggle = useCallback((id: number) => {
    setIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= MAX ? prev : [...prev, id];
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);
  const remove = useCallback((id: number) => persist(ids.filter(x => x !== id)), [ids, persist]);
  const clear = useCallback(() => persist([]), [persist]);
  const value = useMemo<CompareCtx>(() => ({ ids, has: id => ids.includes(id), toggle, remove, clear, full: ids.length >= MAX }), [ids, toggle, remove, clear]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// If a page forgets the provider, comparing simply does nothing rather than taking the whole page down.
const INERT: CompareCtx = { ids: [], has: () => false, toggle: () => {}, remove: () => {}, clear: () => {}, full: false };

export function useCompare(): CompareCtx {
  return useContext(Ctx) ?? INERT;
}

/** A heart-style toggle for product cards and the product page. */
export function CompareButton({ productId, className = '' }: { productId: number; className?: string }) {
  const { has, toggle, full } = useCompare();
  const active = has(productId);
  const disabled = full && !active;
  return (
    <button
      type="button"
      onClick={() => toggle(productId)}
      disabled={disabled}
      aria-pressed={active}
      title={disabled ? 'You can compare up to 4 products' : active ? 'Remove from compare' : 'Add to compare'}
      className={`rounded-full border bg-white/90 p-1.5 text-gray-700 shadow-xs transition hover:text-primary-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-gray-900/80 ${active ? 'border-primary-600 text-primary-700' : 'border-gray-300'} ${className}`}
    >
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 6h7M4 12h7M4 18h7M17 6h3M17 12h3M17 18h3" />
      </svg>
      <span className="sr-only">{active ? 'Remove from compare' : 'Add to compare'}</span>
    </button>
  );
}

/** A slim bar that follows the shopper while they pick products. Renders nothing when the list is empty. */
export function CompareBar() {
  const { ids, clear } = useCompare();
  if (ids.length === 0) return null;
  return (
    <div className="fixed bottom-14 left-0 right-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-2 shadow-top backdrop-blur dark:bg-gray-900/95 lg:bottom-0">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-gray-700 dark:text-gray-200"><span className="font-semibold">{ids.length}</span> of 4 selected to compare</p>
        <div className="flex items-center gap-2">
          <Link href="/compare" className="rounded-lg bg-primary-600 px-4 py-1.5 font-medium text-white hover:bg-primary-700">Compare</Link>
          <button onClick={clear} className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800">
            <XMarkIcon width={16} /> Clear
          </button>
        </div>
      </div>
    </div>
  );
}
