"use client"
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { compareProducts } from '@/app/api/storefront';
import { useCompare } from './CompareContext';
import { money } from '@/components/Admin/format';
import { imgProps } from '@/Helpers/images';
import { XMarkIcon } from '@heroicons/react/24/outline';
import Loading from '../Loading';

type Spec = { group: string | null; label: string; value: string };
type Compared = {
  productid: number; title: string; price: string; discount: string; stock: number; stars: number;
  brand: string | null; category: string | null; imglink: string | null; imgalt: string | null;
  reviews: number; specs: Spec[] | null;
};

export default function ComparePage() {
  const { ids, remove, clear } = useCompare();
  const [products, setProducts] = useState<Compared[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    if (ids.length === 0) { setProducts([]); setError(null); return; }
    setLoading(true);
    compareProducts(ids).then(r => {
      if (!live) return;
      if (r.status === 200) {
        setProducts(r.data.products ?? []);
        setError(r.data.dropped?.length ? 'Some products are no longer available and were removed from the comparison.' : null);
      } else {
        setError(r.error ?? 'Could not load the comparison');
        setProducts([]);
      }
      setLoading(false);
    });
    return () => { live = false; };
  }, [ids]);

  // Every spec label any of the products carry, in the order they first appear.
  const specLabels = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of products) for (const s of p.specs ?? []) {
      const key = s.label.trim();
      if (key && !seen.has(key)) { seen.add(key); out.push(key); }
    }
    return out;
  }, [products]);

  const specValue = (p: Compared, label: string) =>
    (p.specs ?? []).filter(s => s.label.trim() === label).map(s => s.value).join(', ') || '—';

  const rows: { label: string; value: (p: Compared) => React.ReactNode }[] = [
    { label: 'Price', value: p => <span className="font-semibold text-gray-900">{money(p.discount)}{Number(p.price) > Number(p.discount) && <span className="ml-2 text-sm font-normal text-gray-400 line-through">{money(p.price)}</span>}</span> },
    { label: 'Brand', value: p => p.brand ?? '—' },
    { label: 'Category', value: p => p.category ?? '—' },
    { label: 'Availability', value: p => p.stock > 0 ? <span className="text-green-700">In stock</span> : <span className="text-red-600">Out of stock</span> },
    { label: 'Rating', value: p => p.reviews > 0 ? <span><span aria-hidden className="text-amber-500">&#9733;</span> {Number(p.stars).toFixed(1)} <span className="text-gray-400">({p.reviews})</span></span> : 'No reviews yet' },
  ];

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Compare products</h1>
          <p className="mt-1 text-sm text-gray-600">Up to four products, side by side. Your selection is remembered in this browser.</p>
        </div>
        {products.length > 0 && <button onClick={clear} className="text-sm font-medium text-primary-700 hover:underline">Clear all</button>}
      </div>

      {error && <p role="status" className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{error}</p>}
      {loading && <div className="relative h-40"><Loading /></div>}

      {!loading && ids.length === 0 && (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <p className="text-gray-700">Nothing to compare yet.</p>
          <p className="mt-1 text-sm text-gray-500">Use the compare button on any product card to add it here.</p>
          <Link href="/categories/phones" className="mt-4 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700">Browse products</Link>
        </div>
      )}

      {!loading && ids.length > 0 && products.length < 2 && (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <p className="text-gray-700">Add at least two products to compare them.</p>
          <Link href="/categories/phones" className="mt-4 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700">Keep browsing</Link>
        </div>
      )}

      {!loading && products.length >= 2 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-10 w-36 border-b border-r bg-white p-4 align-bottom text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900">Product</th>
                {products.map(p => (
                  <th key={p.productid} scope="col" className="min-w-[180px] border-b p-4 align-top">
                    <div className="relative">
                      <button onClick={() => remove(p.productid)} aria-label={`Remove ${p.title}`} className="absolute right-0 top-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><XMarkIcon width={16} /></button>
                      <Link href={`/product/${p.productid}`} className="block">
                        {p.imglink ? <img {...imgProps(p.imglink, '160px')} alt={p.imgalt || p.title} className="mx-auto mb-2 h-28 w-28 rounded-md object-cover" /> : <div className="mx-auto mb-2 h-28 w-28 rounded-md bg-gray-100" />}
                        <span className="line-clamp-2 font-medium text-gray-900 hover:text-primary-700">{p.title}</span>
                      </Link>
                      <Link href={`/product/${p.productid}`} className="mt-2 inline-block text-xs font-medium text-primary-700 hover:underline">View product</Link>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.label} className="border-b last:border-0">
                  <th scope="row" className="sticky left-0 z-10 border-r bg-gray-50 p-4 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:bg-gray-800">{r.label}</th>
                  {products.map(p => <td key={p.productid} className="p-4 text-gray-700 dark:text-gray-200">{r.value(p)}</td>)}
                </tr>
              ))}
              {specLabels.map(label => (
                <tr key={label} className="border-b last:border-0">
                  <th scope="row" className="sticky left-0 z-10 border-r bg-gray-50 p-4 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:bg-gray-800">{label}</th>
                  {products.map(p => <td key={p.productid} className="p-4 text-gray-700 dark:text-gray-200">{specValue(p, label)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
