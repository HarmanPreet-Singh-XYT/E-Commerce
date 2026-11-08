"use client"
import Link from 'next/link';
import { useEffect } from 'react';

/** Shown instead of a blank screen when a page throws while rendering. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-6">
      <div role="alert" className="max-w-md text-center">
        <h1 className="text-2xl font-bold text-gray-900">Something went wrong</h1>
        <p className="mt-3 text-gray-600">We hit a problem loading this page. Nothing you did caused it, and no order or payment was affected. Please try again.</p>
        {error.digest && <p className="mt-2 text-xs text-gray-400">Reference: {error.digest}</p>}
        <div className="mt-8 flex justify-center gap-3">
          <button onClick={reset} className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Try again</button>
          <Link href="/" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-white">Go home</Link>
        </div>
      </div>
    </main>
  );
}
