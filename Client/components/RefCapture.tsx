'use client'
import { useEffect } from 'react';
import { affiliateClick, affiliateConfig } from '@/app/api/affiliate';

/** Remembers `?aff=` (affiliate) and `?ref=` (customer referral) and records one affiliate click per browser. Renders nothing. */
export default function RefCapture() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const clean = (v: string | null) => (v ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    const affiliate = clean(params.get('aff'));
    const referral = clean(params.get('ref'));
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    if (referral.length >= 3) {
      document.cookie = `ref_code=${encodeURIComponent(referral)}; Max-Age=${60 * 86400}; Path=/; SameSite=Lax${secure}`;
    }
    if (affiliate.length < 3) return;
    (async () => {
      let days = 30;
      const cfg = await affiliateConfig();
      if (cfg.status === 200 && Number(cfg.data?.cookieDays) > 0) days = Number(cfg.data.cookieDays);
      document.cookie = `aff_ref=${encodeURIComponent(affiliate)}; Max-Age=${days * 86400}; Path=/; SameSite=Lax${secure}`;
      try {
        if (!localStorage.getItem(`aff_click_${affiliate}`)) {
          localStorage.setItem(`aff_click_${affiliate}`, String(Date.now()));
          await affiliateClick(affiliate);
        }
      } catch { /* storage may be blocked; the cookie still works */ }
    })();
  }, []);
  return null;
}
