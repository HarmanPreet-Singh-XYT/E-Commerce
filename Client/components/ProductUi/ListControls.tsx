import { useEffect, useMemo, useRef, useState } from 'react'

export type SortKey = 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest';
export const PAGE_SIZE = 12;

type Sortable = { productid: number; discount: string; stars?: number; stock?: number };

export type Filters = { min: string; max: string; rating: number; inStock: boolean };
export const NO_FILTERS: Filters = { min: '', max: '', rating: 0, inStock: false };
export const filtersActive = (f: Filters) => f.min !== '' || f.max !== '' || f.rating > 0 || f.inStock;
const passes = (p: Sortable, f: Filters) => {
  const price = parseFloat(p.discount);
  if (f.min !== '' && price < Number(f.min)) return false;
  if (f.max !== '' && price > Number(f.max)) return false;
  if (f.rating > 0 && (p.stars ?? 0) < f.rating) return false;
  if (f.inStock && p.stock !== undefined && p.stock <= 0) return false;
  return true;
};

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
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const sorted = useMemo(() => products.filter(p => passes(p, filters)).sort(SORTS[sort]), [products, sort, filters]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const first = useRef(true);
  useEffect(() => { setPage(1); }, [products.length, sort, filters]);
  const current = Math.min(page, pages);
  const visible = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const goTo = (p: number) => {
    setPage(p);
    if (!first.current) document.getElementById('product-list-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    first.current = false;
  };
  return { visible, total: sorted.length, all: products.length, sort, setSort, filters, setFilters, page: current, pages, goTo };
}

export const ListToolbar = ({ total, sort, setSort, filters, setFilters, all }: { total: number; sort: SortKey; setSort: (s: SortKey) => void; filters?: Filters; setFilters?: (f: Filters) => void; all?: number }) => (
  <div id="product-list-top" className="border-b pb-2">
   <div className="flex flex-wrap items-center justify-between gap-3">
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
   {filters && setFilters && (all ?? 0) > 1 && (
    <form aria-label="Filter products" className="mt-3 flex flex-wrap items-end gap-3 text-sm text-gray-700" onSubmit={e => e.preventDefault()}>
      <label className="flex flex-col">Min price<input type="number" min={0} inputMode="decimal" value={filters.min} onChange={e => setFilters({ ...filters, min: e.target.value })} className="w-24 rounded-md border border-gray-300 px-2 py-1" /></label>
      <label className="flex flex-col">Max price<input type="number" min={0} inputMode="decimal" value={filters.max} onChange={e => setFilters({ ...filters, max: e.target.value })} className="w-24 rounded-md border border-gray-300 px-2 py-1" /></label>
      <label className="flex flex-col">Rating
        <select value={filters.rating} onChange={e => setFilters({ ...filters, rating: Number(e.target.value) })} className="rounded-md border border-gray-300 bg-white px-2 py-1">
          <option value={0}>Any</option><option value={4}>4 stars &amp; up</option><option value={3}>3 stars &amp; up</option><option value={2}>2 stars &amp; up</option>
        </select></label>
      <label className="flex items-center gap-2 pb-1"><input type="checkbox" checked={filters.inStock} onChange={e => setFilters({ ...filters, inStock: e.target.checked })} /> In stock only</label>
      {filtersActive(filters) && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="pb-1 text-primary-700 underline">Clear filters</button>}
    </form>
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
