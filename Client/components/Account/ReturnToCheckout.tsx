"use client"
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { useAppSelector } from '@/app/hooks'

/** Only ever returns to a path on this site, so the ?next= parameter can't be used as an open redirect. */
export const safeNext = (raw: string | null): string | null =>
  raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') && /^[\w\-./%?=&]+$/.test(raw) ? raw : null;

const Banner = () => {
  const next = safeNext(useSearchParams().get('next'));
  const addresses = useAppSelector((s) => s.userState.addresses);
  if (!next) return null;
  const ready = addresses.length > 0;
  return (
    <div role="status" className="w-[95%] mx-auto my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50 px-5 py-3 text-sm">
      <span>{ready ? 'Your address is saved. You can finish your order now.' : 'Add a delivery address, then come back to finish your order.'}</span>
      {ready && <Link href={next} className="rounded-lg bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700">Continue to checkout &rarr;</Link>}
    </div>
  );
};

const ReturnToCheckout = () => <Suspense fallback={null}><Banner /></Suspense>;
export default ReturnToCheckout;
