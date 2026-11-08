import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "About us", "description": "Who we are and what we stand for."};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
