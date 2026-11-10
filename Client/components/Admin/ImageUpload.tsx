"use client"
import React, { useEffect, useRef, useState } from 'react';

const TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX = 5 * 1024 * 1024;

// Asked once per page load and shared by every upload button on the screen.
let enabledCheck: Promise<boolean> | undefined;
const uploadsEnabled = () => (enabledCheck ??= fetch('/api/upload', { cache: 'no-store' }).then(r => r.json()).then(d => d.enabled !== false, () => true));

/**
 * "Upload image" button: sends the picked file to the server and hands back its address. It works for sellers and
 * admins alike; which one is decided by where on the site it is used.
 */
export default function ImageUpload({ onUploaded, label = 'Upload image', disabled }: { onUploaded: (url: string) => void; label?: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  useEffect(() => { let live = true; void uploadsEnabled().then(e => live && setEnabled(e)); return () => { live = false; }; }, []);

  const send = async (file: File) => {
    setError(null);
    if (!TYPES.includes(file.type)) return setError('Choose a JPEG, PNG, GIF or WebP image.');
    if (file.size > MAX) return setError('That image is over 5 MB. Choose a smaller one.');
    setBusy(true);
    try {
      const where = window.location.pathname;
      // '/sellers/12' is a public store page (a shopper), not the seller dashboard.
      const as = /^\/seller(\/|$)/.test(where) ? 'seller' : /^\/admin(\/|$)/.test(where) ? 'admin' : 'customer';
      const res = await fetch(`/api/upload?as=${as}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) onUploaded(data.url); else setError(data.error ?? 'Upload failed. Please try again.');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  // Uploads switched off by the store: only the link box next to this button remains.
  if (!enabled) return null;
  return (
    <span className="inline-flex flex-col">
      <input ref={input} type="file" accept={TYPES.join(',')} className="sr-only" aria-label={label} tabIndex={-1} onChange={e => { const f = e.target.files?.[0]; if (f) void send(f); }} />
      <button type="button" disabled={busy || disabled} onClick={() => input.current?.click()} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Uploading…' : label}</button>
      {error && <span role="alert" className="mt-1 max-w-xs text-xs text-red-600">{error}</span>}
    </span>
  );
}
