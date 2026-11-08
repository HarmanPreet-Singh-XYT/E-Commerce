import { useEffect, useMemo, useRef, useState } from 'react'

export type SortKey = 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest';
export const PAGE_SIZE = 12;

type Sortable = { productid: number; discount: string; stars?: number };

const SORTS: Record<SortKey, (a: Sortable, b: Sortable) => number> = {
  featured: () => 0, // keep the server's order
  'price-asc': (a, b) => parseFloat(a.discount) - parseFloat(b.discount),
  'price-desc': (a, b) => parseFloat(b.discount) - parseFloat(a.discount),
  rating: (a, b) => (b.stars ?? 0) - (a.stars ?? 0),
  newest: (a, b) => b.productid - a.productid,
};

/** Sorts a list and slices it into pages. Resets to page 1 whenever the list or the sort changes. */
export function useProductList<T extends Sortable>(products: T[]) {
  const [sort, setSort] = useState<SortKey>('featured');
  const [page, setPage] = useState(1);
  const sorted = useMemo(() => [...products].sort(SORTS[sort]), [products, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const first = useRef(true);
  useEffect(() => { setPage(1); }, [products.length, sort]);
  const current = Math.min(page, pages);
  const visible = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const goTo = (p: number) => {
    setPage(p);
    if (!first.current) document.getElementById('product-list-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    first.current = false;
  };
  return { visible, total: sorted.length, sort, setSort, page: current, pages, goTo };
}

export const ListToolbar = ({ total, sort, setSort }: { total: number; sort: SortKey; setSort: (s: SortKey) => void }) => (
  <div id="product-list-top" className="flex flex-wrap items-center justify-between gap-3 border-b pb-2">
    <h1 className="font-semibold text-lg tracking-wide">Products <span className="text-sm font-normal text-gray-500">({total})</span></h1>
    {total > 1 && (
      <label className="flex items-center gap-2 text-sm text-gray-600">
        Sort by
        <select value={sort} onChange={e => setSort(e.target.value as SortKey)} className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900">
          <option value="featured">Featured</option>
          <option value="price-asc">Price: low to high</option>
          <option value="price-desc">Price: high to low</option>
          <option value="rating">Top rated</option>
          <option value="newest">Newest</option>
        </select>
      </label>
    )}
  </div>
);

export const Pager = ({ page, pages, goTo }: { page: number; pages: number; goTo: (p: number) => void }) => {
  if (pages <= 1) return null;
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter(n => n === 1 || n === pages || Math.abs(n - page) <= 1);
  return (
    <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-2 text-sm">
      <button onClick={() => goTo(page - 1)} disabled={page <= 1} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Previous</button>
      {nums.map((n, i) => (
        <span key={n} className="flex items-center gap-2">
          {i > 0 && n - nums[i - 1] > 1 && <span aria-hidden className="text-gray-400">&hellip;</span>}
          <button onClick={() => goTo(n)} aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`}
            className={`h-8 min-w-8 rounded-md border px-2 ${n === page ? 'border-primary-600 bg-primary-600 text-white' : 'hover:bg-gray-50'}`}>{n}</button>
        </span>
      ))}
      <button onClick={() => goTo(page + 1)} disabled={page >= pages} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Next</button>
    </nav>
  );
};
