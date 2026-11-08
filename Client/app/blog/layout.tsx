import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Blog", "description": "News, guides and stories from the store."};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
