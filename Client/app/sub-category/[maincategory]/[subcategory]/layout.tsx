import type { Metadata } from 'next';

const nice = (s: string) => decodeURIComponent(s).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export async function generateMetadata({ params }: { params: Promise<{ maincategory: string; subcategory: string }> }): Promise<Metadata> {
  const { maincategory, subcategory } = await params;
  return { title: `${nice(subcategory)} (${nice(maincategory)})`, description: `Browse ${nice(subcategory)} in ${nice(maincategory)}.` };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
