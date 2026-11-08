import type { Metadata } from 'next';

export async function generateMetadata({ params }: { params: Promise<{ productName: string }> }): Promise<Metadata> {
  const { productName } = await params;
  let q = productName;
  try { q = decodeURIComponent(productName); } catch { /* keep the raw text */ }
  return { title: `Search: ${q.slice(0, 60)}`, robots: { index: false, follow: true } };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
