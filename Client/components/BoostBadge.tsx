'use client'
import Link from 'next/link';
import { useEffect } from 'react';
import { trackBoost } from '@/app/api/boost';

/** Labels a sponsored product and records one impression per mount; the click is recorded on the way through. */
export default function BoostBadge({ campaignId, productId }: { campaignId: number; productId: number }) {
  useEffect(() => { trackBoost(campaignId, 'impression'); }, [campaignId]);
  return (
    <Link href={`/product/${productId}`} onClick={() => { trackBoost(campaignId, 'click'); }} className="inline-flex w-fit rounded-sm bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-700 hover:bg-primary-100 dark:bg-primary-950 dark:text-primary-300">
      Sponsored
    </Link>
  );
}
