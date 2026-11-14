"use client"
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { fetchStoreInfo, type StoreInfo } from '@/app/api/storeInfo';

/**
 * The thin strip above the navigation. Its text, link and on/off come from Admin → Settings, so it can never
 * disagree with the rest of the shop. A dismissal is remembered per message, so a new message reliably reappears.
 */
export default function AnnouncementBar() {
  const [info, setInfo] = useState<StoreInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { fetchStoreInfo().then(setInfo); }, []);
  const a = info?.announcement;
  useEffect(() => {
    if (!a?.announcementText) return;
    try { setDismissed(localStorage.getItem('announcement_dismissed') === a.announcementText); } catch { /* private mode */ }
  }, [a?.announcementText]);
  if (!a?.announcementActive || !a.announcementText || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem('announcement_dismissed', a.announcementText); } catch { /* private mode */ }
  };
  const text = <span className="truncate">{a.announcementText}</span>;
  return (
    <div role="region" aria-label="Store announcement" className="relative w-full bg-primary-600 text-white">
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 px-10 py-2 text-center text-sm">
        {a.announcementLink
          ? <Link href={a.announcementLink} className="truncate font-medium underline-offset-2 hover:underline">{text}</Link>
          : <p className="truncate font-medium">{text}</p>}
      </div>
      <button onClick={dismiss} aria-label="Dismiss announcement" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/90 hover:bg-white/15 hover:text-white">
        <XMarkIcon width={18} />
      </button>
    </div>
  );
}
