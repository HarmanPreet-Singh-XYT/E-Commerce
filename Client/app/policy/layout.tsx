import type { Metadata } from 'next';
import { STORE_NAME } from '@/Helpers/store';

// A plain string title here would switch off the site-wide "| Store name" suffix for /policy/*, so define the template too.
export const metadata: Metadata = { title: { default: 'Policies', template: `%s | ${STORE_NAME}` } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
