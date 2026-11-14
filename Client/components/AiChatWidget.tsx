'use client'
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { askAssistant } from '@/app/api/aiChat';
import { fetchStoreInfo } from '@/app/api/storeInfo';

type Msg = { role: 'user' | 'assistant'; text: string };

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
    try {
      let s = localStorage.getItem('ai_chat_session');
      if (!s) { s = crypto.randomUUID(); localStorage.setItem('ai_chat_session', s); }
      session.current = s;
    } catch { session.current = ''; }
    fetchStoreInfo().then((i: any) => setEnabled(!!i?.aiConfigured));
  }, []);
  if (!enabled || path.startsWith('/admin')) return null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || !session.current) return;
    setMessages(m => [...m, { role: 'user', text }]);
    setInput(''); setBusy(true);
    const r = await askAssistant(session.current, text);
    setMessages(m => [...m, { role: 'assistant', text: r.status === 200 ? r.data.answer : (r.error ?? 'Sorry, I could not answer that just now.') }]);
    setBusy(false);
  };
  return (
    <div className="fixed bottom-20 right-4 z-40">
      {open && (
        <div className="mb-2 flex h-96 w-80 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2 dark:border-gray-800"><span className="text-sm font-semibold text-gray-900 dark:text-gray-100">Store assistant</span><button type="button" aria-label="Close assistant" className="text-gray-500 hover:text-gray-900 dark:hover:text-white" onClick={() => setOpen(false)}>&times;</button></div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {messages.length === 0 && <p className="text-gray-500">Ask about products, sizing or how delivery works. For order-specific help, contact the store.</p>}
            {messages.map((m, i) => <div key={i} className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 ${m.role === 'user' ? 'ml-auto bg-primary-600 text-white' : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200'}`}>{m.text}</div>)}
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
