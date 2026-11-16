'use client'
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { imgProps } from '@/Helpers/images';
import { baseMoney } from '@/components/Admin/format';

/**
 * Recently viewed products.
 *
 * Kept in the browser, not on the account: it is a convenience for the current visitor and
 * nobody should be tracked across devices for it. Never throws — private-mode storage and a
 * full quota both just mean the list is empty.
 */

const KEY = 'recentlyViewed.v1';
const MAX = 12;

export interface ViewedProduct {
  productid: number;
  title: string;
  price: number;
  imglink?: string | null;
  imgalt?: string | null;
}

const read = (): ViewedProduct[] => {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(p => p && Number(p.productid) > 0).slice(0, MAX) : [];
  } catch {
    return [];
  }
};

const write = (list: ViewedProduct[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* quota: not important enough to fail over */ }
};

/** Records a product view, moving a repeat view to the front rather than duplicating it. */
export const recordView = (p: ViewedProduct): void => {
  if (!p?.productid) return;
  const rest = read().filter(x => x.productid !== p.productid);
  write([p, ...rest]);
  window.dispatchEvent(new Event('recently-viewed'));
};

export const clearViewed = (): void => {
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
  window.dispatchEvent(new Event('recently-viewed'));
};

/** The strip shown under a product: everything seen before, except this product. */
export const RecentlyViewed = ({ excludeId, title = 'Recently viewed' }: { excludeId?: number; title?: string }) => {
  const [items, setItems] = useState<ViewedProduct[]>([]);

  useEffect(() => {
    const sync = () => setItems(read().filter(p => p.productid !== excludeId));
    sync();
    window.addEventListener('recently-viewed', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('recently-viewed', sync); window.removeEventListener('storage', sync); };
  }, [excludeId]);

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="recently-viewed-heading" className="w-full py-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="recently-viewed-heading" className="text-lg font-semibold text-gray-900">{title}</h2>
        <button
          type="button"
          onClick={() => { clearViewed(); setItems([]); }}
          className="text-sm text-gray-500 underline underline-offset-2 hover:text-gray-700"
        >
          Clear history
        </button>
      </div>
      <ul className="flex gap-3 overflow-x-auto pb-2">
        {items.map(p => (
          <li key={p.productid} className="w-32 shrink-0 sm:w-40">
            <Link href={`/product/${p.productid}`} className="group block">
              <div className="aspect-square overflow-hidden rounded-lg bg-gray-50">
                {p.imglink
                  ? <img {...imgProps(p.imglink, '160px')} alt={p.imgalt || p.title} className="h-full w-full object-cover transition-transform motion-safe:group-hover:scale-105" />
                  : <div className="h-full w-full" />}
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-gray-800 group-hover:underline">{p.title}</p>
              <p className="text-sm font-medium text-gray-900">{baseMoney(p.price)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
