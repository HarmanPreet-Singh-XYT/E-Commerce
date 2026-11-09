import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicSeller } from '@/app/api/seller';
import { money, percentOff } from '@/components/Admin/format';
import { absolute, imgProps, siteBase, socialImage } from '@/Helpers/images';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const r = await publicSeller(id);
  if (r.status !== 200) return { title: 'Seller not found', robots: { index: false } };
  const { seller, products } = r.data;
  const description = (seller.business_description ?? `Shop ${products.length} products from ${seller.company_name}.`).replace(/\s+/g, ' ').slice(0, 160);
  const img = socialImage(products[0]?.imglink, products[0]?.imgalt ?? seller.company_name);
  const url = `${siteBase()}/sellers/${id}`;
  return {
    title: seller.company_name, description, alternates: { canonical: url },
    openGraph: { title: seller.company_name, description, url, type: 'website', ...(img ? { images: [img] } : {}) },
    twitter: { card: img ? 'summary_large_image' : 'summary', title: seller.company_name, description, ...(img ? { images: [img.url] } : {}) },
  };
}

export default async function SellerStore({ params }: { params: Promise<{ id: string }> }) {
  const r = await publicSeller(Number((await params).id));
  if (r.status !== 200) notFound();
  const { seller, products } = r.data;
  const ld = { '@context': 'https://schema.org', '@type': 'Organization', name: seller.company_name, url: `${siteBase()}/sellers/${seller.seller_id}`, ...(seller.business_description ? { description: seller.business_description } : {}), ...(seller.store_url ? { sameAs: [seller.store_url] } : {}), ...(absolute(products[0]?.imglink) ? { image: absolute(products[0].imglink) } : {}) };
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <Link href="/" className="text-sm text-primary-700 hover:underline">&larr; Home</Link>
      <header className="mt-3 border-b pb-6">
        <h1 className="text-3xl font-semibold text-gray-900">{seller.company_name}</h1>
        <p className="mt-1 text-sm text-gray-500">Selling since {new Date(seller.join_date).getFullYear()} · {products.length} product{products.length === 1 ? '' : 's'}</p>
        {seller.business_description && <p className="mt-3 max-w-2xl whitespace-pre-line text-gray-700">{seller.business_description}</p>}
        {seller.store_url && <a href={seller.store_url} rel="noopener noreferrer nofollow" target="_blank" className="mt-2 inline-block text-sm text-primary-700 hover:underline">{seller.store_url}</a>}
      </header>
      {products.length === 0 ? <p className="py-16 text-center text-gray-500">This seller has nothing on sale right now.</p> : (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {products.map((p: any) => {
            const off = percentOff(p.price, p.discount);
            return (
              <li key={p.productid} className="overflow-hidden rounded-xl border bg-white">
                <Link href={`/product/${p.productid}`}>
                  <img {...imgProps(p.imglink, '(min-width:1024px) 25vw, (min-width:768px) 33vw, 50vw')} alt={p.imgalt || p.title} className="aspect-square w-full object-cover" />
                  <div className="space-y-1 p-3">
                    <p className="truncate text-sm font-medium text-gray-900">{p.title}</p>
                    <p className="flex items-baseline gap-2"><span className="font-bold">{money(p.discount)}</span>{off > 0 && <><span className="text-sm text-gray-400 line-through">{money(p.price)}</span><span className="text-xs font-medium text-green-600">{off}% off</span></>}</p>
                    {p.stock <= 0 && <p className="text-xs font-medium text-red-600">Sold out</p>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
