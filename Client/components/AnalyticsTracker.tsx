'use client'
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { trackView } from '@/app/api/analytics';

/** First-party page-view counter, only after the shopper accepts analytics. No cookies are read. */
export default function AnalyticsTracker() {
  const path = usePathname();
  const session = useRef<string>('');
  const sent = useRef<string>('');

  useEffect(() => {
    try {
      let id = localStorage.getItem('analytics_session');
      if (!id) { id = crypto.randomUUID(); localStorage.setItem('analytics_session', id); }
      session.current = id;
    } catch { session.current = ''; }
  }, []);

  useEffect(() => {
    if (!path || path.startsWith('/admin')) return;
    const send = () => {
      let consent = '';
      try { consent = localStorage.getItem('cookieConsent.v1') ?? ''; } catch { /* private mode */ }
      if (consent !== 'accepted' || !session.current) return;
      if (sent.current === path) return;
      sent.current = path;
      trackView(path, session.current, document.referrer || undefined);
    };
    send();
    window.addEventListener('consent-changed', send);
    return () => window.removeEventListener('consent-changed', send);
  }, [path]);

  return null;
}
