import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicSeller } from '@/app/api/seller';
import { money, percentOff } from '@/components/Admin/format';
import Price from '@/components/Price';
import ContactSeller from '@/components/Messages/ContactSeller';
import { absolute, imgProps, siteBase, socialImage } from '@/Helpers/images';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const r = await publicSeller(id);
  if (r.status !== 200) return { title: 'Seller not found', robots: { index: false } };
  const { seller, products } = r.data;
  const description = (seller.business_description ?? `Shop ${products.length} products from ${seller.company_name}.`).replace(/\s+/g, ' ').slice(0, 160);
  const img = socialImage(seller.banner_url || seller.profile_image_url || products[0]?.imglink, seller.company_name);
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
  const ld = { '@context': 'https://schema.org', '@type': 'Organization', ...(seller.rating ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(seller.rating).toFixed(1), reviewCount: seller.review_count } } : {}), name: seller.company_name, url: `${siteBase()}/sellers/${seller.seller_id}`, ...(seller.business_description ? { description: seller.business_description } : {}), ...(seller.store_url ? { sameAs: [seller.store_url] } : {}), ...(absolute(products[0]?.imglink) ? { image: absolute(products[0].imglink) } : {}) };
  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <Link href="/" className="text-sm text-primary-700 hover:underline">&larr; Home</Link>
      {seller.banner_url && <img {...imgProps(seller.banner_url, '(min-width:1152px) 1152px, 100vw')} alt="" className="mt-3 h-40 w-full rounded-xl object-cover md:h-56" />}
      <header className="mt-3 border-b pb-6">
        <div className="flex items-center gap-4">
          {seller.profile_image_url && <img {...imgProps(seller.profile_image_url, '64px')} alt="" className="h-16 w-16 rounded-full border object-cover" />}
          <div>
            <h1 className="text-3xl font-semibold text-gray-900">{seller.company_name}</h1>
            {seller.tagline && <p className="text-gray-600">{seller.tagline}</p>}
            {seller.rating !== null && seller.rating !== undefined && <p className="text-sm text-gray-600"><span aria-hidden className="text-amber-500">&#9733;</span> <span className="font-medium">{Number(seller.rating).toFixed(1)}</span> from {seller.review_count} review{seller.review_count === 1 ? '' : 's'} of their products</p>}
          </div>
        </div>
        <p className="mt-1 text-sm text-gray-500">Selling since {new Date(seller.join_date).getFullYear()} · {products.length} product{products.length === 1 ? '' : 's'}</p>
        {seller.business_description && <p className="mt-3 max-w-2xl whitespace-pre-line text-gray-700">{seller.business_description}</p>}
        {seller.shipping_rate !== null && seller.shipping_rate !== undefined && <p className="mt-3 text-sm text-gray-700">Shipping from this seller: {Number(seller.shipping_rate) === 0 ? 'free' : <Price value={seller.shipping_rate} />}{seller.free_shipping_over !== null && seller.free_shipping_over !== undefined && Number(seller.shipping_rate) > 0 ? <>, free on their items over <Price value={seller.free_shipping_over} /></> : null}.</p>}
        {(seller.shipping_policy || seller.return_policy) && (
          <div className="mt-4 grid gap-4 text-sm text-gray-700 md:grid-cols-2">
            {seller.shipping_policy && <section><h2 className="font-semibold text-gray-900">Shipping</h2><p className="mt-1 whitespace-pre-line">{seller.shipping_policy}</p></section>}
            {seller.return_policy && <section><h2 className="font-semibold text-gray-900">Returns</h2><p className="mt-1 whitespace-pre-line">{seller.return_policy}</p></section>}
          </div>
        )}
        <ContactSeller sellerId={seller.seller_id} className="mt-3 block" />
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
                    <p className="flex items-baseline gap-2"><span className="font-bold"><Price value={p.discount} /></span>{off > 0 && <><span className="text-sm text-gray-400 line-through"><Price value={p.price} /></span><span className="text-xs font-medium text-green-600">{off}% off</span></>}</p>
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
