import type { Metadata } from 'next';

const nice = (s: string) => decodeURIComponent(s).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  return { title: nice(category), description: `Shop ${nice(category)}: new arrivals, best sellers and deals.` };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
