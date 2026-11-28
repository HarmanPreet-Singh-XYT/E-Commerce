"use client"
import { useEffect, useState } from 'react';
import { fetchStoreInfo } from '@/app/api/storeInfo';
import Price from '@/components/Price';

/** "Add $X more for free shipping" with a bar, from the store's real threshold. Renders nothing when shipping is never free. */
export default function FreeShippingProgress({ subtotal }: { subtotal: number }) {
  const [threshold, setThreshold] = useState<number | null>(null);
  useEffect(() => { let live = true; fetchStoreInfo().then(i => { if (live) setThreshold(i?.freeShippingThreshold ?? null); }); return () => { live = false; }; }, []);
  if (!threshold || subtotal <= 0) return null;
  const left = threshold - subtotal;
  const pct = Math.min(100, Math.round((subtotal / threshold) * 100));
  return (
    <div className="mb-3">
      <p className="text-sm text-gray-700" role="status">
        {left > 0 ? <>Add <Price value={left} /> more for free shipping.</> : 'You qualify for free shipping.'}
      </p>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200" aria-hidden>
        <div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
