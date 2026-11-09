import type { Metadata } from 'next';
import backendClient from '@/Helpers/backendClient';
import { socialImage, siteBase } from '@/Helpers/images';
import { STORE_NAME } from '@/Helpers/store';
import App from './App'

export const dynamic = 'force-dynamic';

/** The first live banner is the face of the store, so it is the picture a shared link to the home page shows. */
async function firstBanner(): Promise<{ imglink: string; middletitle: string } | null> {
  try { return (await backendClient.get('/api/home/banner')).data.data?.[0] ?? null; } catch { return null; }
}

export async function generateMetadata(): Promise<Metadata> {
  const b = await firstBanner();
  const img = socialImage(b?.imglink, b?.middletitle ?? STORE_NAME);
  const description = 'Shop at a discount: fashion, electronics and more, delivered to your door.';
  return {
    description, alternates: { canonical: siteBase() },
    openGraph: { title: STORE_NAME, description, url: siteBase(), type: 'website', siteName: STORE_NAME, ...(img ? { images: [img] } : {}) },
    twitter: { card: img ? 'summary_large_image' : 'summary', title: STORE_NAME, description, ...(img ? { images: [img.url] } : {}) },
  };
}

const page = () => {
  // Lets search engines offer a search box for the store right in their results.
  const ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: STORE_NAME, url: siteBase(), potentialAction: { '@type': 'SearchAction', target: `${siteBase()}/search/{search_term_string}`, 'query-input': 'required name=search_term_string' } };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <App/>
    </>
  )
}

export default page
