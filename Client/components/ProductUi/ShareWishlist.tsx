"use client"
import { useEffect, useState } from 'react';
import { wishlistShareOff, wishlistShareOn, wishlistShareStatus } from '@/app/api/wishlistShare';

/** Lets a signed-in customer publish (and later switch off) a read-only link to their wishlist. */
export default function ShareWishlist() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; wishlistShareStatus().then(r => { if (live) setToken(r.status === 200 ? r.data?.token ?? null : null); }); return () => { live = false; }; }, []);
  const link = token ? `${window.location.origin}/wishlist/${token}` : '';
  const turnOn = async () => { setBusy(true); setErr(null); const r = await wishlistShareOn(); if (r.status === 201) setToken(r.data.token); else setErr('Could not create a link. Please try again.'); setBusy(false); };
  const turnOff = async () => { setBusy(true); setErr(null); const r = await wishlistShareOff(); if (r.status === 200) setToken(null); else setErr('Could not switch sharing off. Please try again.'); setBusy(false); };
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr('Copy did not work. Select the link and copy it by hand.'); } };
  if (token === undefined) return null;
  return (
    <div className="mt-4 rounded-md border border-gray-200 p-3 text-sm text-gray-700">
      {token ? (
        <>
          <p className="font-medium text-gray-900">Your wishlist is shared</p>
          <div className="mt-2 flex gap-2"><input readOnly aria-label="Wishlist link" value={link} onFocus={e => e.target.select()} className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-xs" />
            <button type="button" onClick={copy} className="rounded-md bg-gray-900 px-3 py-1 text-xs font-medium text-white">{copied ? 'Copied' : 'Copy'}</button></div>
          <button type="button" disabled={busy} onClick={turnOff} className="mt-2 text-xs text-red-700 underline">Stop sharing</button>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={turnOn} className="font-medium text-primary-700 hover:text-primary-500">Share my wishlist</button>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-red-600">{err}</p>}
    </div>
  );
}
