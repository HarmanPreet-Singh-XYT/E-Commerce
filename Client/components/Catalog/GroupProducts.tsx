"use client"
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fetchBrandProducts, fetchCollectionProducts } from '@/app/api/catalog';
import CategoryProducts from '../Categories/CategoryProducts';

/** A brand's or a collection's products in the same list the category pages use (sorting, filters and paging included). */
export default function GroupProducts({ kind }: { kind: 'brand' | 'collection' }) {
  const { slug } = useParams<{ slug: string }>();
  const [state, setState] = useState<{ loading: boolean; title?: string; description?: string | null; products: any[]; missing?: boolean }>({ loading: true, products: [] });
  useEffect(() => {
    (kind === 'brand' ? fetchBrandProducts(slug) : fetchCollectionProducts(slug)).then(r => {
      if (r.status !== 200) return setState({ loading: false, products: [], missing: true });
      const g = kind === 'brand' ? r.data.brand : r.data.collection;
      document.title = `${g.name} | ${kind === 'brand' ? 'Brands' : 'Collections'}`;
      setState({ loading: false, title: g.name, description: g.description, products: r.data.products });
    });
  }, [kind, slug]);
  if (state.missing) return <div className="px-4 py-16 text-center"><h1 className="text-xl font-semibold">{kind === 'brand' ? 'Brand' : 'Collection'} not found</h1><Link className="mt-3 inline-block text-primary-700 underline" href="/brands">Browse brands &amp; collections</Link></div>;
  return (
    <div className="w-full max-w-[1100px] px-4 py-8">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500"><Link href="/brands" className="hover:underline">Brands &amp; collections</Link> / <span>{state.title ?? '…'}</span></nav>
      <h1 className="mt-2 text-2xl font-semibold tracking-wide">{state.title}</h1>
      {state.description && <p className="mt-2 max-w-3xl text-gray-600">{state.description}</p>}
      <div className="mt-4 flex"><CategoryProducts dataChecked={!state.loading} products={state.products} loading={state.loading} /></div>
    </div>
  );
}
