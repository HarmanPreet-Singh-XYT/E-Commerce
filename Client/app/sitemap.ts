import type { MetadataRoute } from 'next';
import backendClient from '@/Helpers/backendClient';

export const dynamic = 'force-dynamic';

const base = () => (process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000').replace(/\/$/, '');

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const fixed = ['', '/about', '/blog', '/contact', '/brands', '/our-services', '/policy', '/policy/privacypolicy', '/policy/terms&conditions', '/policy/refund&cancellation']
    .map(path => ({ url: `${base()}${path}`, lastModified: now, changeFrequency: 'weekly' as const, priority: path === '' ? 1 : 0.4 }));
  try {
    const { data } = await backendClient.get('/api/seo/sitemap');
    const mains = [...new Set<string>(data.categories.map((c: { maincategory: string | null }) => c.maincategory).filter(Boolean))];
    return [
      ...fixed,
      ...mains.map(m => ({ url: `${base()}/categories/${m.toLowerCase()}`, lastModified: now, changeFrequency: 'daily' as const, priority: 0.8 })),
      ...data.categories.filter((c: { maincategory: string | null }) => c.maincategory).map((c: { maincategory: string; name: string }) => ({
        url: `${base()}/sub-category/${c.maincategory.toLowerCase()}/${encodeURIComponent(c.name.split(' ').join('-'))}`,
        lastModified: now, changeFrequency: 'daily' as const, priority: 0.7,
      })),
      ...(data.brands ?? []).map((b: { slug: string }) => ({ url: `${base()}/brands/${b.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.6 })),
      ...(data.collections ?? []).map((c: { slug: string }) => ({ url: `${base()}/collections/${c.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.6 })),
      ...(data.sellers ?? []).map((x: { seller_id: number }) => ({ url: `${base()}/sellers/${x.seller_id}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.5 })),
      ...data.articles.map((a: { article_id: number; published_date: string }) => ({ url: `${base()}/blog/${a.article_id}`, lastModified: new Date(a.published_date), changeFrequency: 'monthly' as const, priority: 0.5 })),
      ...data.products.map((p: { productid: number; updatedat: string }) => ({
        url: `${base()}/product/${p.productid}`, lastModified: new Date(p.updatedat), changeFrequency: 'weekly' as const, priority: 0.9,
      })),
    ];
  } catch {
    // If the API is down, still serve the static part rather than failing crawlers outright.
    return fixed;
  }
}
