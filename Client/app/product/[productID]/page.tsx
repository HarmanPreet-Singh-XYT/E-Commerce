import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import backendClient from '@/Helpers/backendClient';
import ProductClient from './ProductClient';

type Facts = {
  productid: number; title: string; description: string | null; price: string; stock: number; stars: number | null;
  category: string | null; image: string | null; review_count: number;
};

// One cheap, view-neutral lookup shared by the metadata and the JSON-LD block.
async function load(id: string): Promise<Facts | null> {
  if (!/^\d{1,10}$/.test(id)) return null;
  try {
    const res = await backendClient.get(`/api/seo/product/${id}`);
    return res.data;
  } catch {
    return null;
  }
}

const base = () => process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000';
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export async function generateMetadata({ params }: { params: Promise<{ productID: string }> }): Promise<Metadata> {
  const { productID } = await params;
  const p = await load(productID);
  if (!p) return { title: 'Product not found', robots: { index: false } };
  const description = clip((p.description ?? `Buy ${p.title}`).replace(/\s+/g, ' '), 160);
  const url = `${base()}/product/${p.productid}`;
  return {
    title: p.title,
    description,
    alternates: { canonical: url },
    openGraph: { title: p.title, description, url, type: 'website', ...(p.image?.startsWith('http') ? { images: [p.image] } : {}) },
    twitter: { card: 'summary_large_image', title: p.title, description },
  };
}

export default async function Page({ params }: { params: Promise<{ productID: string }> }) {
  const { productID } = await params;
  const p = await load(productID);
  // A real 404 (not a 200 shell), so search engines drop archived or deleted products.
  if (!p) notFound();
  // schema.org Product markup is what makes price/stock/rating eligible for rich search results.
  const jsonLd = p && {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.title,
    description: p.description ?? undefined,
    image: p.image?.startsWith('http') ? [p.image] : undefined,
    category: p.category ?? undefined,
    url: `${base()}/product/${p.productid}`,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'USD',
      price: Number(p.price).toFixed(2),
      availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url: `${base()}/product/${p.productid}`,
    },
    ...(p.review_count > 0 && p.stars ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(p.stars).toFixed(1), reviewCount: p.review_count } } : {}),
  };
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />}
      <ProductClient />
    </>
  );
}
