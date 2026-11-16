'use client'
import { useEffect, useRef, useState } from 'react';
import { fetchFacets } from '@/app/api/storefront';

export interface Facet { key: string; label: string; values: { value: string; label: string; count: number }[] }

/**
 * Faceted filters: colour, size, brand and price band, each with a count.
 *
 * Counts come from the server for the current selection, so a shopper sees what each choice
 * would leave before making it, and a chosen colour keeps showing the other colours that
 * still have stock.
 *
 * Each group is a native `<details>` disclosure: it opens and closes with Enter or Space and
 * is announced correctly without any ARIA of our own.
 */
export interface FacetSelection {
  brand?: string;
  color?: string;
  size?: string;
  priceBand?: string;
}

const GROUPS: { key: keyof FacetSelection; facet: string }[] = [
  { key: 'priceBand', facet: 'price' },
  { key: 'brand', facet: 'brand' },
  { key: 'color', facet: 'color' },
  { key: 'size', facet: 'size' },
];

export default function FacetSidebar({
  categoryid,
  category,
  selection,
  onChange,
}: {
  categoryid?: number | null;
  category?: string | null;
  selection: FacetSelection;
  onChange: (next: FacetSelection) => void;
}) {
  const [facets, setFacets] = useState<Facet[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Guards against a slow earlier request overwriting a newer one.
  const seq = useRef(0);

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams();
    if (categoryid) q.set('categoryid', String(categoryid));
    else if (category) q.set('category', category);
    // The other groups constrain this group's counts, exactly as the listing does.
    if (selection.brand) q.set('brand', selection.brand);
    if (selection.color) q.set('color', selection.color);
    if (selection.size) q.set('size', selection.size);
    if (selection.priceBand) q.set('priceBand', selection.priceBand);

    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    fetchFacets(q.toString()).then(r => {
      if (!live || mine !== seq.current) return;
      if (r.status === 200 && r.data) setFacets(r.data.facets as Facet[]);
      else { setFacets([]); setError('Filters are unavailable right now.'); }
      setLoading(false);
    });
    return () => { live = false; };
  }, [categoryid, category, selection.brand, selection.color, selection.size, selection.priceBand]);

  const chosen = Object.values(selection).filter(Boolean).length;
  const toggle = (key: keyof FacetSelection, value: string) => {
    onChange({ ...selection, [key]: selection[key] === value ? undefined : value });
  };

  return (
    <aside aria-label="Filter products" className="w-full text-sm">
      {chosen > 0 && (
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs text-gray-600">{chosen} filter{chosen === 1 ? '' : 's'} applied</span>
          <button type="button" className="text-xs text-primary-700 underline underline-offset-2" onClick={() => onChange({})}>Clear all</button>
        </div>
      )}

      {error && <p className="mb-2 text-xs text-amber-700">{error}</p>}
      {loading && !facets && <p className="mb-2 text-xs text-gray-500">Loading filters…</p>}

      {facets?.map(facet => {
        const group = GROUPS.find(g => g.facet === facet.key);
        if (!group) return null;
        return (
          <details key={facet.key} open={chosen > 0} className="group border-b border-gray-200 py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between py-1 font-medium text-gray-900 [&::-webkit-details-marker]:hidden">
              {facet.label}
              <span aria-hidden="true" className="text-gray-400 transition-transform group-open:rotate-180">⌄</span>
            </summary>
            <ul className="mt-1 space-y-1">
              {facet.values.map(v => {
                const active = selection[group.key] === v.value;
                return (
                  <li key={v.value}>
                    <button
                      type="button"
                      onClick={() => toggle(group.key, v.value)}
                      aria-pressed={active}
                      className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${active ? 'bg-primary-50 font-medium text-primary-800' : 'hover:bg-gray-50'}`}
                    >
                      <span>{v.label}</span>
                      <span className="text-xs text-gray-500">{v.count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}

      {facets && facets.length === 0 && !error && (
        <p className="text-xs text-gray-500">No filters apply to this selection.</p>
      )}
    </aside>
  );
}