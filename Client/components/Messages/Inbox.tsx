"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { msgList } from '@/app/api/messages';
import { Badge, Empty, Notice, Pager, when } from '@/components/Admin/ui';

type Who = 'customer' | 'seller' | 'admin';

/** Conversation list shared by the shopper, seller and admin screens. `base` is where a row links to. */
export default function Inbox({ who, base, showFilter }: { who: Who; base: string; showFilter?: boolean }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<'open' | 'closed' | 'all'>('all');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    msgList(who, page, state === 'all' ? undefined : state === 'closed').then(r => {
      if (!live) return;
      if (r.status === 200) setRows(r.data.conversations); else setErr(r.status === 401 ? 'Please sign in to see your messages.' : r.error ?? 'Could not load messages.');
    });
    return () => { live = false; };
  }, [who, page, state]);
  const unreadOf = (c: any) => (who === 'customer' ? c.customer_unread : who === 'seller' ? c.seller_unread : 0);
  return (
    <div className="space-y-3">
      {err && <Notice kind="error">{err}</Notice>}
      {showFilter && (
        <div className="flex gap-2 text-sm" role="group" aria-label="Show">
          {(['all', 'open', 'closed'] as const).map(s => <button key={s} onClick={() => { setPage(1); setState(s); }} aria-pressed={state === s} className={`rounded-full px-3 py-1 ${state === s ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700'}`}>{s[0].toUpperCase() + s.slice(1)}</button>)}
        </div>
      )}
      {!rows ? (!err && <Empty>Loading&hellip;</Empty>) : rows.length === 0 ? <Empty>No conversations yet.</Empty> : (
        <ul className="divide-y divide-gray-100 rounded-lg bg-white shadow-xs">
          {rows.map(c => (
            <li key={c.conversationid}>
              <Link href={`${base}/${c.conversationid}`} className="block px-4 py-3 hover:bg-gray-50">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-sm ${unreadOf(c) > 0 ? 'font-semibold text-gray-900' : 'text-gray-800'}`}>{c.subject}</span>
                  {unreadOf(c) > 0 && <span className="rounded-full bg-primary-600 px-2 text-xs text-white">{unreadOf(c)} new</span>}
                  {c.closed_at && <Badge value="Closed" />}
                  <span className="ml-auto text-xs text-gray-500">{when(c.last_message_at)}</span>
                </div>
                <p className="mt-0.5 text-xs text-gray-500">{who === 'customer' ? c.company_name : who === 'seller' ? c.customer_name : `${c.customer_name} → ${c.company_name}`}{c.product_title ? ` · ${c.product_title}` : ''}{c.orderid ? ` · Order #${c.orderid}` : ''}</p>
                <p className="mt-1 truncate text-sm text-gray-600">{c.last_body}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows && (page > 1 || rows.length === 30) && (
        <div className="flex justify-between text-sm">
          <button disabled={page === 1} onClick={() => setPage(page - 1)} className="text-primary-700 disabled:text-gray-400">&larr; Newer</button>
          <button disabled={rows.length < 30} onClick={() => setPage(page + 1)} className="text-primary-700 disabled:text-gray-400">Older &rarr;</button>
        </div>
      )}
    </div>
  );
}
