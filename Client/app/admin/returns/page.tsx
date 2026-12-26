"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adminReturns, adminUpdateReturn } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Pager, inputCls, money, run, when } from '@/components/Admin/ui';

const NEXT: Record<string, { to: string; label: string; variant?: 'danger' }[]> = {
  Requested: [{ to: 'Approved', label: 'Approve' }, { to: 'Rejected', label: 'Reject', variant: 'danger' }],
  Approved: [{ to: 'Received', label: 'Mark received' }, { to: 'Rejected', label: 'Reject', variant: 'danger' }],
  Received: [{ to: 'Refunded', label: 'Refund & restock' }],
  Rejected: [], Refunded: [],
};

export default function AdminReturns() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminReturns({ page, status });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load returns' });
  }, [status, page]);
  useEffect(() => { load(); }, [load]);

  const move = async (id: number, to: string) => {
    if (to === 'Refunded' && !confirm('Refund the full order and return the items to stock?')) return;
    setBusy(id);
    if (await run(setMsg, () => adminUpdateReturn(id, to, notes[id]), `Return #${id} marked ${to}`)) await load();
    setBusy(null);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Returns</h1>
      <select aria-label="Filter by status" className={inputCls} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
        {['', 'Requested', 'Approved', 'Received', 'Rejected', 'Refunded'].map(s => <option key={s} value={s}>{s || 'All returns'}</option>)}
      </select>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!data ? <Empty>Loading&hellip;</Empty> : data.returns.length === 0 ? <Card><Empty><p className="font-medium text-gray-700">No returns yet</p><p className="mt-1">When a customer asks to return a delivered order it shows up here for you to approve or decline.</p></Empty></Card> : (
        <div className="space-y-3">
          {data.returns.map((r: any) => (
            <Card key={r.returnid}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 text-sm">
                  <div className="flex items-center gap-2"><span className="font-semibold">Return #{r.returnid}</span><Badge value={r.status} />
                    <Link className="text-primary-700 hover:underline" href={`/admin/orders/${r.orderid}`}>Order #{r.orderid}</Link></div>
                  <div className="text-gray-600">{r.username} &middot; {r.email} &middot; {money(r.totalamount)} &middot; {when(r.createdat)}</div>
                  <p className="text-gray-900">&ldquo;{r.reason}&rdquo;</p>
                  {r.admin_note && <p className="text-gray-500">Note: {r.admin_note}</p>}
                  {r.sellers > 1 && <p className="text-xs text-amber-700">Shared order: items from {r.sellers} sellers.</p>}
                  {r.seller_notes?.map((n: any, i: number) => <p key={i} className="text-xs text-gray-600"><strong>{n.seller}</strong> {n.decision === 'Agree' ? 'agrees' : 'disagrees'}{n.note ? `: “${n.note}”` : ''}</p>)}
                </div>
                {NEXT[r.status]?.length > 0 && (
                  <div className="flex w-full flex-col gap-2 sm:w-72">
                    <input aria-label={`Note for return ${r.returnid}`} className={inputCls} placeholder="Note to customer (optional)" value={notes[r.returnid] ?? ''} onChange={e => setNotes({ ...notes, [r.returnid]: e.target.value })} />
                    <div className="flex flex-wrap gap-2">{NEXT[r.status].map(a => <Button key={a.to} variant={a.variant} disabled={busy === r.returnid} onClick={() => move(r.returnid, a.to)}>{a.label}</Button>)}</div>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {data && <Pager page={page} total={data.total ?? data.returns.length} limit={data.limit ?? 20} onPage={setPage} />}
    </div>
  );
}
