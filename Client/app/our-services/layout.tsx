import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Our services", "description": "Delivery, support and guarantees."};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
