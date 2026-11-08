import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Contact us", "description": "Questions or feedback? Get in touch."};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
