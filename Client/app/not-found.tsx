import Link from 'next/link';
import { STORE_NAME } from '@/Helpers/store';

export const metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-6">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary-700">Error 404</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-900">We can&rsquo;t find that page</h1>
        <p className="mt-3 text-gray-600">The link may be broken, or the page may have moved. Here are some places to get back on track at {STORE_NAME}.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Back to the store</Link>
          <Link href="/orders" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-white">My orders</Link>
          <Link href="/faq" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-white">Help &amp; FAQ</Link>
        </div>
      </div>
    </main>
  );
}
