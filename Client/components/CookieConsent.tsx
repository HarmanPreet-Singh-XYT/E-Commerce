"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/next';

const KEY = 'cookieConsent.v1';
type Choice = 'accepted' | 'declined';

/** Asks once before any analytics runs. The store's own cookies (sign-in, cart) are essential and need no consent. */
export default function CookieConsent() {
  const [choice, setChoice] = useState<Choice | null | undefined>(undefined); // undefined: not read yet
  useEffect(() => {
    try { const v = localStorage.getItem(KEY); setChoice(v === 'accepted' || v === 'declined' ? v : null); } catch { setChoice(null); }
  }, []);
  const pick = (c: Choice) => {
    setChoice(c);
    try { localStorage.setItem(KEY, c); } catch { /* the banner just returns next visit */ }
    window.dispatchEvent(new Event('consent-changed'));
  };
  return (
    <>
      {choice === 'accepted' && <Analytics />}
      {choice === null && (
        <div role="dialog" aria-label="Cookies" className="fixed inset-x-0 bottom-0 z-50 border-t border-gray-200 bg-white p-4 shadow-lg">
          <div className="mx-auto flex max-w-4xl flex-col gap-3 text-sm text-gray-700 sm:flex-row sm:items-center">
            <p className="flex-1">We use essential cookies to keep you signed in and your cart working. With your permission we also use anonymous analytics to see which pages are used. <Link href="/policy/privacypolicy" className="underline">Privacy policy</Link></p>
            <div className="flex gap-2">
              <button onClick={() => pick('declined')} className="rounded-lg border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50">Essential only</button>
              <button onClick={() => pick('accepted')} className="rounded-lg bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700">Accept analytics</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
