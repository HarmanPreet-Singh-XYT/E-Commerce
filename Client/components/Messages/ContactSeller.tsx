"use client"
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { msgStart } from '@/app/api/messages';
import ImageUpload from '@/components/Admin/ImageUpload';

/** "Message the seller" button that opens a small form. Used on product pages and seller stores. */
export default function ContactSeller({ sellerId, productId, orderId, subject: initial = '', className = '' }: { sellerId: number; productId?: number; orderId?: number; subject?: string; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(initial);
  const [body, setBody] = useState('');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const r = await msgStart({ seller_id: sellerId, productid: productId ?? null, orderid: orderId ?? null, subject, body, image });
    if (r.status === 201) { router.push(`/messages/${r.data.conversationid}`); return; }
    if (r.status === 401) setSignIn(true); else setErr(r.error ?? 'Your message was not sent. Please check it and try again.');
    setBusy(false);
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`text-sm text-primary-700 hover:underline ${className}`}>Message the seller</button>;
  return (
    <form onSubmit={submit} className={`mt-2 w-full max-w-md space-y-2 rounded-lg border border-gray-200 bg-white p-4 text-sm ${className}`}>
      <h2 className="font-semibold text-gray-900">Message the seller</h2>
      {signIn && <p role="alert" className="text-red-600">Please <Link className="underline" href={`/sign-in?next=${encodeURIComponent(typeof window === 'undefined' ? '/' : window.location.pathname)}`}>sign in</Link> to send a message.</p>}
      {err && <p role="alert" className="text-red-600">{err}</p>}
      <label className="block">Subject<input required minLength={2} maxLength={200} value={subject} onChange={e => setSubject(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-1.5" /></label>
      <label className="block">Message<textarea required={!image} rows={4} maxLength={2000} value={body} onChange={e => setBody(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 px-3 py-1.5" /></label>
      {image && <div className="flex items-center gap-2 text-xs text-gray-600"><img src={image} alt="" className="h-12 w-12 rounded border object-cover" />Picture attached<button type="button" onClick={() => setImage('')} className="underline">Remove</button></div>}
      <ImageUpload label="Attach a picture" onUploaded={setImage} disabled={busy} />
      <div className="flex gap-2">
        <button disabled={busy} className="rounded-lg bg-primary-600 px-4 py-2 text-white hover:bg-primary-700 disabled:opacity-50">{busy ? 'Sending…' : 'Send'}</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-4 py-2 text-gray-600 hover:bg-gray-100">Cancel</button>
      </div>
    </form>
  );
}
