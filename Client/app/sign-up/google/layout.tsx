import type { Metadata } from 'next';

export const metadata: Metadata = {"title": "Finish creating your account", "robots": {"index": false, "follow": false}};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
