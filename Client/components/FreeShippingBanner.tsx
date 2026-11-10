"use client"
import { useEffect, useState } from 'react';
import { fetchStoreInfo } from '@/app/api/storeInfo';
import Price from '@/components/Price';

/** "FREE SHIPPING ... OVER $55", read from the store's real setting and shown in the shopper's currency. Nothing when shipping is never free. */
export default function FreeShippingBanner() {
  const [threshold, setThreshold] = useState<number | null | undefined>(undefined);
  useEffect(() => { let live = true; fetchStoreInfo().then(i => { if (live) setThreshold(i ? i.freeShippingThreshold : null); }); return () => { live = false; }; }, []);
  if (!threshold) return <p className='text-sm text-silver'>&nbsp;</p>; // keeps the bar's layout while loading or when there is no offer
  return <p className='text-sm text-silver'>FREE SHIPPING ON ORDERS OVER - <Price value={threshold} /></p>;
}
