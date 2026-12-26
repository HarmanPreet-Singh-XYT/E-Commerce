import { useEffect, useMemo, useRef, useState } from 'react'

export type SortKey = 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest';
export const PAGE_SIZE = 12;

type Sortable = { productid: number; discount: string; stars?: number; stock?: number; brand?: string | null };

export type Filters = { min: string; max: string; rating: number; inStock: boolean; brand: string };
export type Facets = { inStock: number; rating: Record<number, number>; brands: Record<string, number> };
export const NO_FILTERS: Filters = { min: '', max: '', rating: 0, inStock: false, brand: '' };
export const filtersActive = (f: Filters) => f.min !== '' || f.max !== '' || f.rating > 0 || f.inStock || f.brand !== '';
const passes = (p: Sortable, f: Filters) => {
  const price = parseFloat(p.discount);
  if (f.min !== '' && price < Number(f.min)) return false;
  if (f.max !== '' && price > Number(f.max)) return false;
  if (f.rating > 0 && (p.stars ?? 0) < f.rating) return false;
  if (f.inStock && p.stock !== undefined && p.stock <= 0) return false;
  if (f.brand && (p.brand ?? '') !== f.brand) return false;
  return true;
};

const SORTS: Record<SortKey, (a: Sortable, b: Sortable) => number> = {
  featured: () => 0, // keep the server's order
  'price-asc': (a, b) => parseFloat(a.discount) - parseFloat(b.discount),
  'price-desc': (a, b) => parseFloat(b.discount) - parseFloat(a.discount),
  rating: (a, b) => (b.stars ?? 0) - (a.stars ?? 0),
  newest: (a, b) => b.productid - a.productid,
};

const SORT_KEYS = Object.keys({ featured: 1, 'price-asc': 1, 'price-desc': 1, rating: 1, newest: 1 });
const readUrl = () => {
  const q = new URLSearchParams(window.location.search);
  const sort = q.get('sort') ?? '';
  return {
    sort: (SORT_KEYS.includes(sort) ? sort : 'featured') as SortKey,
    filters: { min: q.get('min') ?? '', max: q.get('max') ?? '', rating: Math.min(5, Math.max(0, Number(q.get('rating')) || 0)), inStock: q.get('instock') === '1', brand: q.get('brand') ?? '' } as Filters,
    page: Math.max(1, parseInt(q.get('page') ?? '1', 10) || 1),
  };
};

/** Sorts a list and slices it into pages. The sort, filters and page live in the address, so a filtered list can be shared or bookmarked. */
export function useProductList<T extends Sortable>(products: T[]) {
  const [sort, setSort] = useState<SortKey>('featured');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [ready, setReady] = useState(false);
  useEffect(() => { const u = readUrl(); setSort(u.sort); setFilters(u.filters); setPage(u.page); setReady(true); }, []);
  const sorted = useMemo(() => products.filter(p => passes(p, filters)).sort(SORTS[sort]), [products, sort, filters]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const first = useRef(true);
  // Changing the sort or the filters starts again at page 1. The first load keeps the page from the address.
  const sig = JSON.stringify([sort, filters]);
  const last = useRef<{ sig: string; len: number } | null>(null);
  useEffect(() => {
    if (!ready) return;
    const prev = last.current;
    last.current = { sig, len: products.length };
    if (prev && (prev.sig !== sig || (prev.len !== products.length && prev.len !== 0))) setPage(1);
  }, [ready, sig, products.length]);
  const current = Math.min(page, pages);
  useEffect(() => {
    if (!ready || products.length === 0) return;
    const q = new URLSearchParams(window.location.search);
    const set = (k: string, v: string | null) => { if (v) q.set(k, v); else q.delete(k); };
    set('sort', sort === 'featured' ? null : sort); set('min', filters.min || null); set('max', filters.max || null);
    set('rating', filters.rating ? String(filters.rating) : null); set('instock', filters.inStock ? '1' : null); set('brand', filters.brand || null);
    set('page', current > 1 ? String(current) : null);
    const next = `${window.location.pathname}${q.toString() ? `?${q}` : ''}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(null, '', next);
  }, [ready, products.length, sort, filters, current]);
  const visible = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const goTo = (p: number) => {
    setPage(p);
    if (!first.current) document.getElementById('product-list-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    first.current = false;
  };
  const brands = useMemo(() => [...new Set(products.map(p => p.brand).filter((b): b is string => !!b))].sort(), [products]);
  // How many products each choice would leave, given every OTHER active filter (so a count never contradicts the list).
  const facets = useMemo<Facets>(() => {
    const count = (f: Filters) => products.filter(p => passes(p, f)).length;
    const brandCounts: Record<string, number> = {};
    for (const b of brands) brandCounts[b] = count({ ...filters, brand: b });
    return {
      inStock: count({ ...filters, inStock: true }),
      rating: { 4: count({ ...filters, rating: 4 }), 3: count({ ...filters, rating: 3 }), 2: count({ ...filters, rating: 2 }) },
      brands: brandCounts,
    };
  }, [products, filters, brands]);
  return { visible, brands, facets, total: sorted.length, all: products.length, sort, setSort, filters, setFilters, page: current, pages, goTo };
}

export const ListToolbar = ({ total, sort, setSort, filters, setFilters, all, brands = [], facets }: {
  total: number; sort: SortKey; setSort: (s: SortKey) => void; filters?: Filters; setFilters?: (f: Filters) => void; all?: number; brands?: string[]; facets?: Facets;
}) => (
  <div id="product-list-top" className="border-b pb-2">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <h1 className="font-semibold text-lg tracking-wide">Products <span className="text-sm font-normal text-gray-500">({total})</span></h1>
    <div className="flex flex-wrap items-center gap-3">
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
   </div>
   {filters && setFilters && (all ?? 0) > 1 && (
    <form aria-label="Filter products" className="mt-3 flex flex-wrap items-end gap-3 text-sm text-gray-700" onSubmit={e => e.preventDefault()}>
      <label className="flex flex-col">Min price<input type="number" min={0} inputMode="decimal" value={filters.min} onChange={e => setFilters({ ...filters, min: e.target.value })} className="w-24 rounded-md border border-gray-300 px-2 py-1" /></label>
      <label className="flex flex-col">Max price<input type="number" min={0} inputMode="decimal" value={filters.max} onChange={e => setFilters({ ...filters, max: e.target.value })} className="w-24 rounded-md border border-gray-300 px-2 py-1" /></label>
      <label className="flex flex-col">Rating
        <select value={filters.rating} onChange={e => setFilters({ ...filters, rating: Number(e.target.value) })} className="rounded-md border border-gray-300 bg-white px-2 py-1">
          <option value={0}>Any</option>
          {[4, 3, 2].map(n => <option key={n} value={n}>{n} stars &amp; up{facets ? ` (${facets.rating[n]})` : ''}</option>)}
        </select></label>
      {brands.length > 0 && <label className="flex flex-col">Brand
        <select value={filters.brand} onChange={e => setFilters({ ...filters, brand: e.target.value })} className="rounded-md border border-gray-300 bg-white px-2 py-1">
          <option value="">All brands</option>{brands.map(b => <option key={b} value={b}>{b}{facets ? ` (${facets.brands[b] ?? 0})` : ''}</option>)}
        </select></label>}
      <label className="flex items-center gap-2 pb-1"><input type="checkbox" checked={filters.inStock} onChange={e => setFilters({ ...filters, inStock: e.target.checked })} /> In stock only{facets && !filters.inStock ? ` (${facets.inStock})` : ''}</label>
      {filtersActive(filters) && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="pb-1 text-primary-700 underline">Clear filters</button>}
    </form>
   )}
   {filters && setFilters && filtersActive(filters) && (
    <ul aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      {([
        filters.min !== '' && ['Min price ' + filters.min, { ...filters, min: '' }],
        filters.max !== '' && ['Max price ' + filters.max, { ...filters, max: '' }],
        filters.rating > 0 && [`${filters.rating} stars & up`, { ...filters, rating: 0 }],
        filters.inStock && ['In stock', { ...filters, inStock: false }],
        filters.brand !== '' && [filters.brand, { ...filters, brand: '' }],
      ].filter(Boolean) as [string, Filters][]).map(([label, next]) => (
        <li key={label}>
          <button type="button" onClick={() => setFilters(next)} aria-label={`Remove filter: ${label}`} className="inline-flex items-center gap-1 rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-primary-800 hover:bg-primary-100">
            {label}<span aria-hidden className="text-base leading-none">&times;</span>
          </button>
        </li>
      ))}
    </ul>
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
