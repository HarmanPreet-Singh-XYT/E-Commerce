"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchBrands, fetchCollections } from '@/app/api/catalog';

type Item = { slug: string; name: string; description?: string | null; products: number; featured?: boolean };

const Grid = ({ title, base, items }: { title: string; base: string; items: Item[] }) => (
  <section className="mt-8">
    <h2 className="text-xl font-semibold tracking-wide">{title}</h2>
    <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(i => (
        <li key={i.slug}>
          <Link href={`${base}/${i.slug}`} className="block h-full rounded-xl border p-4 transition-shadow hover:shadow-lg">
            <div className="flex items-center justify-between gap-2"><span className="font-semibold text-gray-900">{i.name}</span><span className="text-sm text-gray-500">{i.products} {i.products === 1 ? 'product' : 'products'}</span></div>
            {i.description && <p className="mt-2 line-clamp-3 text-sm text-gray-600">{i.description}</p>}
          </Link>
        </li>
      ))}
    </ul>
  </section>
);

export default function BrandsPage() {
  const [brands, setBrands] = useState<Item[] | null>(null);
  const [collections, setCollections] = useState<Item[]>([]);
  useEffect(() => {
    fetchBrands().then(r => setBrands(r.status === 200 ? r.data.brands : []));
    fetchCollections().then(r => r.status === 200 && setCollections(r.data.collections));
  }, []);
  return (
    <div className="w-full max-w-[1100px] px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-wide">Brands &amp; collections</h1>
      {brands === null ? <p role="status" className="mt-6 text-gray-500">Loading&hellip;</p> : <>
        {brands.length > 0 && <Grid title="Shop by brand" base="/brands" items={brands.filter(b => b.products > 0)} />}
        {collections.filter(c => c.products > 0).length > 0 && <Grid title="Collections" base="/collections" items={collections.filter(c => c.products > 0)} />}
        {brands.length === 0 && collections.length === 0 && <p className="mt-6 text-gray-600">Nothing here yet. <Link className="text-primary-700 underline" href="/">Back to the shop</Link></p>}
      </>}
    </div>
  );
}
