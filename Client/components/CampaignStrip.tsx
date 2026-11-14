'use client'
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { homeCampaigns } from '@/app/api/campaigns';

/** A scheduled top strip on the home page. Each banner can be dismissed on this device. */
export default function CampaignStrip() {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => {
    homeCampaigns().then(r => {
      if (r.status !== 200) return;
      setItems((r.data?.campaigns ?? []).filter((c: any) => {
        try { return !localStorage.getItem(`campaign_dismiss_${c.bannerid}`); } catch { return true; }
      }));
    });
  }, []);
  if (items.length === 0) return null;
  const c = items[0];
  const dismiss = () => {
    try { localStorage.setItem(`campaign_dismiss_${c.bannerid}`, '1'); } catch { /* private mode */ }
    setItems(items.slice(1));
  };
  return (
    <div role="status" className="relative w-full bg-primary-700 px-8 py-2 text-center text-sm text-white">
      <span className="font-semibold">{c.title}</span>{c.body ? <span className="ml-2">{c.body}</span> : null}
      {c.link_url ? <Link href={c.link_url} className="ml-2 underline">Shop now</Link> : null}
      <button type="button" aria-label="Dismiss announcement" onClick={dismiss} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/80 hover:text-white">&times;</button>
    </div>
  );
}
