'use client'
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { askAssistant } from '@/app/api/aiChat';
import { fetchStoreInfo } from '@/app/api/storeInfo';
import { money } from '@/components/Admin/format';

type Card = { productid: number; title: string; price: number; imglink: string | null; instock: boolean };
type Msg = { role: 'user' | 'assistant'; text: string; products?: Card[] };

/** Storefront shopping assistant. Hidden when the store has no AI key configured. */
export default function AiChatWidget() {
  const path = usePathname();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const session = useRef('');
  useEffect(() => {
    const fallback = () => `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    try {
      let s = localStorage.getItem('ai_chat_session');
      if (!s) {
        s = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : fallback();
        localStorage.setItem('ai_chat_session', s);
      }
      session.current = s;
    } catch { session.current = fallback(); }
    fetchStoreInfo().then((i: any) => setEnabled(!!i?.aiConfigured));
  }, []);
  const hiddenPrefixes = ['/admin', '/seller', '/rider', '/affiliate', '/sell', '/sign-in', '/sign-up', '/forgot-password', '/signed-out'];
  if (!enabled || hiddenPrefixes.some(p => path === p || path.startsWith(`${p}/`))) return null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || !session.current || busy) return;
    setMessages(m => [...m, { role: 'user', text }]);
    setInput(''); setBusy(true);
    try {
      const r = await askAssistant(session.current, text);
      setMessages(m => [...m, { role: 'assistant', text: r.status === 200 ? r.data.answer : (r.error ?? 'Sorry, I could not answer that just now.'), products: r.status === 200 ? r.data.products : undefined }]);
    } catch {
      setMessages(m => [...m, { role: 'assistant', text: 'Sorry, the assistant is unavailable right now. Please try again in a moment.' }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed bottom-[7.5rem] right-4 z-40 lg:bottom-20">
      {open && (
        <div role="dialog" aria-label="Store assistant" aria-live="polite" className="mb-2 flex h-96 w-80 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2 dark:border-gray-800"><span className="text-sm font-semibold text-gray-900 dark:text-gray-100">Store assistant</span><button type="button" aria-label="Close assistant" className="text-gray-500 hover:text-gray-900 dark:hover:text-white" onClick={() => setOpen(false)}>&times;</button></div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {messages.length === 0 && <p className="text-gray-500">Ask about products, or sign in and ask about your cart and orders. I can look things up but can't change them.</p>}
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'ml-auto max-w-[85%]' : 'max-w-[92%]'}>
                <div className={`whitespace-pre-wrap rounded-lg px-3 py-2 ${m.role === 'user' ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200'}`}>{m.text}</div>
                {m.products && m.products.length > 0 && (
                  <ul className="mt-1.5 space-y-1.5">
                    {m.products.map(p => (
                      <li key={p.productid}>
                        <Link href={`/product/${p.productid}`} onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg border border-gray-200 p-1.5 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
                          {p.imglink ? <img src={p.imglink} alt="" className="h-10 w-10 shrink-0 rounded object-contain" /> : <span aria-hidden className="h-10 w-10 shrink-0 rounded border border-dashed border-gray-300" />}
                          <span className="min-w-0 flex-1"><span className="block truncate text-gray-900 dark:text-gray-100">{p.title}</span><span className="text-xs text-gray-500">{money(p.price)} &middot; {p.instock ? 'In stock' : 'Out of stock'}</span></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {busy && <p className="text-xs text-gray-500">Thinking&hellip;</p>}
          </div>
          <form onSubmit={send} className="flex gap-2 border-t border-gray-100 p-2 dark:border-gray-800"><input aria-label="Message the store assistant" className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800" value={input} maxLength={1000} onChange={e => setInput(e.target.value)} placeholder="Ask a question…" /><button className="rounded-md bg-primary-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50" disabled={busy || !input.trim()}>Send</button></form>
        </div>
      )}
      <button type="button" onClick={() => setOpen(o => !o)} className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-600 text-white shadow-lg hover:bg-primary-700" aria-label={open ? 'Close store assistant' : 'Open store assistant'}>
        <span aria-hidden="true">💬</span>
      </button>
    </div>
  );
}
