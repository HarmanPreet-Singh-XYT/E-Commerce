"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { sellerReturnNote, sellerReturns, sellerUpdateReturn } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, Pager, inputCls, run, when } from '@/components/Admin/ui';

const NEXT: Record<string, string[]> = { Requested: ['Approved', 'Rejected'], Approved: ['Received', 'Rejected'], Received: [], Rejected: [], Refunded: [] };

export default function SellerReturns() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await sellerReturns({ page });
    if (r.status === 200) { setRows(r.data.returns); setTotal(Number(r.data.total ?? r.data.returns.length)); setError(null); }
    else { setRows([]); setError(r.error ?? 'Could not load returns'); }
  }, [page]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Returns</h1><p className="mt-1 text-sm text-gray-600">You can approve, reject or mark returns received when the order contains only your items. For mixed orders, and for refunds, the store steps in.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        {!rows ? <Empty>Loading&hellip;</Empty> : rows.length === 0 ? <Empty>No returns.</Empty> : (
          <ul className="divide-y divide-gray-100">{rows.map(r => (
            <li key={r.returnid} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Return #{r.returnid}</span><Link className="text-primary-700 hover:underline" href={`/seller/orders/${r.orderid}`}>order #{r.orderid}</Link><Badge value={r.status} /><span className="text-xs text-gray-500">{when(r.createdat)}</span></div>
              <p className="text-gray-700">{r.reason}</p>{r.admin_note && <p className="text-gray-500">Note: {r.admin_note}</p>}
              {r.sole_seller && NEXT[r.status]?.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="Note for the customer" className={`${inputCls} w-64`} placeholder="Optional note" maxLength={500} value={notes[r.returnid] ?? ''} onChange={e => setNotes({ ...notes, [r.returnid]: e.target.value })} />
                  {NEXT[r.status].map(to => <Button key={to} variant={to === 'Rejected' ? 'danger' : 'primary'} disabled={busyId === r.returnid} onClick={async () => { setBusyId(r.returnid); if (await run(setMsg, () => sellerUpdateReturn(r.returnid, to, notes[r.returnid] || undefined), `Return ${to.toLowerCase()}`)) load(); setBusyId(null); }}>{to === 'Received' ? 'Mark received' : to === 'Approved' ? 'Approve' : 'Reject'}</Button>)}
                </div>
              )}
              {!r.sole_seller && !['Refunded', 'Rejected'].includes(r.status) && (
                <div className="space-y-2 rounded-md bg-gray-50 p-3">
                  <p className="text-xs text-gray-600">The store decides this return because the order includes other sellers’ items. Your items: {r.my_items}. Tell the store what you think:</p>
                  {r.my_note && <p className="text-xs text-gray-700">You said <strong>{r.my_note.decision}</strong>{r.my_note.note ? `: “${r.my_note.note}”` : ''}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <input aria-label="Your comment for the store" className={`${inputCls} w-64`} placeholder="Comment for the store (optional)" maxLength={500} value={notes[r.returnid] ?? ''} onChange={e => setNotes({ ...notes, [r.returnid]: e.target.value })} />
                    {(['Agree', 'Disagree'] as const).map(dec => <Button key={dec} variant={dec === 'Disagree' ? 'ghost' : 'primary'} onClick={async () => { if (await run(setMsg, () => sellerReturnNote(r.returnid, dec, notes[r.returnid] || undefined), 'Your view was sent to the store')) load(); }}>{dec === 'Agree' ? 'I agree' : 'I disagree'}</Button>)}
                  </div>
                </div>
              )}
              {r.sole_seller && r.status === 'Received' && <p className="text-xs text-gray-500">Waiting for the store to issue the refund.</p>}
            </li>
          ))}</ul>
        )}
        {rows && <Pager page={page} total={total} limit={20} onPage={setPage} />}
      </Card>
    </div>
  );
}
