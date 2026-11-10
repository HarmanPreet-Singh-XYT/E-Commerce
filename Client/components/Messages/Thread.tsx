"use client"
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { msgClose, msgOpen, msgReply } from '@/app/api/messages';
import { Button, Empty, Notice, when } from '@/components/Admin/ui';
import ImageUpload from '@/components/Admin/ImageUpload';

type Who = 'customer' | 'seller' | 'admin';
const NAME: Record<string, string> = { customer: 'Customer', seller: 'Seller', admin: 'The store' };

/** One conversation: the messages, a reply box, and (for sellers and admins) close / reopen. */
export default function Thread({ who, id, back, canReply = true }: { who: Who; id: number; back: string; canReply?: boolean }) {
  const [data, setData] = useState<{ conversation: any; messages: any[] } | null>(null);
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const r = await msgOpen(who, id);
    if (r.status === 200) setData(r.data); else setErr(r.status === 404 ? 'This conversation was not found.' : r.status === 401 ? 'Please sign in.' : r.error ?? 'Could not load this conversation.');
  }, [who, id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [data?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !image) return;
    setBusy(true); setErr(null);
    const r = await msgReply(who, id, text, image);
    if (r.status === 201) { setText(''); setImage(''); await load(); } else setErr(r.error ?? 'Your message was not sent. Please try again.');
    setBusy(false);
  };
  const toggle = async () => {
    if (who === 'customer' || !data) return;
    setBusy(true); setErr(null);
    const r = await msgClose(who, id, !data.conversation.closed_at);
    if (r.status === 200) await load(); else setErr(r.error ?? 'Could not update the conversation.');
    setBusy(false);
  };

  if (!data) return <div className="space-y-3"><Link href={back} className="text-sm text-primary-700 hover:underline">&larr; All messages</Link>{err ? <Notice kind="error">{err}</Notice> : <Empty>Loading&hellip;</Empty>}</div>;
  const c = data.conversation;
  const mine = (s: string) => s === who;
  return (
    <div className="space-y-4">
      <Link href={back} className="text-sm text-primary-700 hover:underline">&larr; All messages</Link>
      <header>
        <h1 className="text-xl font-semibold text-gray-900">{c.subject}</h1>
        <p className="mt-1 text-sm text-gray-600">
          {who === 'customer' ? <>With <Link className="text-primary-700 hover:underline" href={`/sellers/${c.seller_id}`}>{c.company_name}</Link></> : who === 'seller' ? <>With {c.customer_name}</> : <>{c.customer_name} and {c.company_name}</>}
          {c.productid && c.product_title ? <> · <Link className="text-primary-700 hover:underline" href={`/product/${c.productid}`}>{c.product_title}</Link></> : null}
          {c.orderid ? <> · Order #{c.orderid}</> : null}
        </p>
      </header>
      {err && <Notice kind="error">{err}</Notice>}
      <ol className="space-y-3" aria-label="Messages">
        {data.messages.map(m => (
          <li key={m.messageid} className={`flex ${mine(m.sender) ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-xl px-4 py-2 text-sm ${mine(m.sender) ? 'bg-primary-600 text-white' : m.sender === 'admin' ? 'bg-amber-50 text-gray-900' : 'bg-gray-100 text-gray-900'}`}>
              {m.image && <a href={m.image} target="_blank" rel="noopener noreferrer"><img src={m.image} alt="Attached picture" loading="lazy" className="mb-2 max-h-64 rounded-lg" /></a>}
              {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
              <p className={`mt-1 text-xs ${mine(m.sender) ? 'text-primary-100' : 'text-gray-500'}`}>{mine(m.sender) ? 'You' : who === 'admin' ? (m.sender === 'seller' ? c.company_name : NAME[m.sender]) : NAME[m.sender] === 'Customer' ? c.customer_name : NAME[m.sender]} · {when(m.createdat)}</p>
            </div>
          </li>
        ))}
        <div ref={end} />
      </ol>
      {c.closed_at ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">This conversation is closed.{who !== 'customer' ? '' : ' Start a new message if you still need help.'}</p> : null}
      {canReply && (!c.closed_at || who === 'admin') && (
        <form onSubmit={send} className="space-y-2">
          <label className="sr-only" htmlFor="reply">Your reply</label>
          <textarea id="reply" rows={3} maxLength={2000} value={text} onChange={e => setText(e.target.value)} className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" placeholder="Write a reply…" />
          {image && <div className="flex items-center gap-2 text-xs text-gray-600"><img src={image} alt="" className="h-12 w-12 rounded border object-cover" />Picture attached<button type="button" onClick={() => setImage('')} className="underline">Remove</button></div>}
          <div className="flex flex-wrap items-center gap-3"><Button disabled={busy || (!text.trim() && !image)}>{busy ? 'Sending…' : 'Send'}</Button><ImageUpload label="Attach a picture" onUploaded={setImage} disabled={busy} /><span className="text-xs text-gray-500">{text.length}/2000</span></div>
        </form>
      )}
      {who !== 'customer' && canReply && <Button variant="ghost" disabled={busy} onClick={toggle}>{c.closed_at ? 'Reopen conversation' : 'Close conversation'}</Button>}
    </div>
  );
}
