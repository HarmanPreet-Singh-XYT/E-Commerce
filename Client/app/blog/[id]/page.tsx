import type { Metadata } from 'next';
import backendClient from '@/Helpers/backendClient';
import ArticleClient from './ArticleClient';

async function load(id: string) {
  if (!/^\d{1,10}$/.test(id)) return null;
  try { return (await backendClient.get(`/api/articles/${id}`)).data.data as { title: string; content: string; imglink: string; author: string; published_date: string; category: string }; } catch { return null; }
}
const base = () => process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const a = await load(id);
  if (!a) return { title: 'Article not found', robots: { index: false } };
  const description = a.content.replace(/\s+/g, ' ').slice(0, 155);
  return { title: a.title, description, alternates: { canonical: `${base()}/blog/${id}` }, openGraph: { title: a.title, description, type: 'article', ...(a.imglink?.startsWith('http') ? { images: [a.imglink] } : {}) } };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await load(id);
  const ld = a && { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, author: { '@type': 'Person', name: a.author }, datePublished: a.published_date, articleSection: a.category, image: a.imglink?.startsWith('http') ? [a.imglink] : undefined };
  return (
    <>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <ArticleClient />
    </>
  );
}
