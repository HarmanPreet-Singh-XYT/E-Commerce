import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Secure payments", "description": "How we protect your payment details."};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
