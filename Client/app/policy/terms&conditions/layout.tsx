import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Terms and conditions"};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
