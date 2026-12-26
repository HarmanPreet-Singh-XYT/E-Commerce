"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminRisk, adminRiskOrder, adminReviewRisk } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, money, run, when } from '@/components/Admin/ui';

const LEVEL_STYLES: Record<string, string> = { high: 'bg-red-100 text-red-700', medium: 'bg-amber-100 text-amber-800', low: 'bg-green-100 text-green-700' };

/** Orders the risk check flagged, with the reasons, so an admin can judge them. */
export default function AdminRisk() {
  const [data, setData] = useState<{ orders: any[]; heldCount: number } | null>(null);
  const [level, setLevel] = useState('');
  const [heldOnly, setHeldOnly] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminRisk({ level: level || undefined, held: heldOnly || undefined });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load risk reviews' });
  }, [level, heldOnly]);
  useEffect(() => { load(); }, [load]);

  const open = useCallback(async (id: number) => {
    setSelected(id);
    setDetail(null);
    const r = await adminRiskOrder(id);
    if (r.status === 200) { setDetail(r.data); setNote(''); }
    else setMsg({ kind: 'error', text: r.error ?? 'Could not load that order' });
  }, []);

  const decide = async (decision: 'approve' | 'hold' | 'cancel') => {
    if (!selected) return;
    if (decision === 'cancel' && !confirm('Cancel this order? Stock is restored and any card payment is refunded. This cannot be undone.')) return;
    if (decision === 'hold' && !confirm('Keep this order on hold for review?')) return;
    setBusy(true);
    const ok = await run(setMsg, () => adminReviewRisk(selected, decision, note.trim() || undefined),
      decision === 'approve' ? 'Order released' : decision === 'cancel' ? 'Order marked for cancellation' : 'Order kept on hold');
    if (ok) { await load(); await open(selected); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Risk review</h1>
        <p className="mt-1 text-sm text-gray-600">
          Orders that scored high on the risk check, and why. A held order cannot be shipped until you release it.
          The score is a prompt to look, not a verdict.
        </p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="On hold" value={data.heldCount} hint="Cannot ship until released" />
          <Stat label="Flagged orders" value={data.orders.length} hint="In this view" />
          <Stat label="High risk" value={data.orders.filter(o => o.level === 'high').length} hint="Score above the threshold" />
        </div>
      )}

      <Card title="Flagged orders" action={
        <div className="flex items-center gap-2">
          <select aria-label="Risk level" className={inputCls} value={level} onChange={e => setLevel(e.target.value)}>
            <option value="">All levels</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
          <label className="flex items-center gap-1 text-sm text-gray-700">
            <input type="checkbox" checked={heldOnly} onChange={e => setHeldOnly(e.target.checked)} /> On hold only
          </label>
        </div>
      }>
        {!data ? <Empty>Loading&hellip;</Empty> : data.orders.length === 0 ? <Empty>Nothing flagged{heldOnly ? ' and on hold' : ''}.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Customer</th><th className="pr-4">Total</th><th className="pr-4">Score</th><th className="pr-4">Why</th><th className="pr-4">Status</th><th /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.orders.map(o => (
                  <tr key={o.orderid}>
                    <td className="py-2 pr-4"><button className="font-medium text-primary-700 hover:underline" onClick={() => open(o.orderid)}>#{o.orderid}</button></td>
                    <td className="pr-4">{o.username}<div className="text-xs text-gray-500">{o.email}</div></td>
                    <td className="pr-4">{money(o.totalamount)}</td>
                    <td className="pr-4"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[o.level] ?? ''}`}>{o.score} · {o.level}</span></td>
                    <td className="pr-4 text-xs text-gray-600">{(o.reasons ?? []).slice(0, 2).join('; ')}{(o.reasons ?? []).length > 2 ? '…' : ''}</td>
                    <td className="pr-4"><Badge value={o.held_at ? 'Processing' : o.decision === 'approve' ? 'Confirmed' : o.decision === 'cancel' ? 'Cancelled' : 'Pending'} /></td>
                    <td className="text-right"><Button variant="ghost" onClick={() => open(o.orderid)}>Review</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && detail && (
        <Card title={`Order #${selected}`} action={<Button variant="ghost" onClick={() => { setSelected(null); setDetail(null); }}>Close</Button>}>
          <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs uppercase text-gray-500">Customer</dt><dd>{detail.username}<div className="text-xs text-gray-500">{detail.email}</div></dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Account age</dt><dd>{when(detail.account_created)}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Total</dt><dd>{money(detail.totalamount)}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Score now</dt><dd>{detail.live?.score ?? 0} · {detail.live?.level}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">On hold</dt><dd>{detail.held_at ? 'Yes' : 'No'}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Status</dt><dd>{detail.orderstatus}</dd></div>
          </dl>

          <h3 className="mb-1 text-sm font-semibold text-gray-900">Why it was flagged</h3>
          {(detail.live?.reasons ?? []).length === 0
            ? <p className="text-sm text-gray-500">Nothing is currently raising its score.</p>
            : <ul className="mb-4 list-inside list-disc text-sm text-gray-700">{(detail.live.reasons as string[]).map((r, i) => <li key={i}>{r}</li>)}</ul>}

          {detail.attempts?.length > 0 && (
            <>
              <h3 className="mb-1 text-sm font-semibold text-gray-900">Recent payment attempts</h3>
              <ul className="mb-4 text-sm text-gray-700">
                {detail.attempts.slice(0, 8).map((a: any, i: number) => (
                  <li key={i}>{when(a.createdat)} — <span className={a.outcome === 'failed' ? 'text-red-600' : 'text-green-700'}>{a.outcome}</span>{a.amount ? ` ${money(a.amount)}` : ''}</li>
                ))}
              </ul>
            </>
          )}

          <div className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-3">
            <label className="flex-1 text-sm text-gray-700">Note <span className="text-xs text-gray-500">(optional)</span>
              <input maxLength={500} className={`${inputCls} mt-1 w-full`} placeholder="Called the customer, they confirmed" value={note} onChange={e => setNote(e.target.value)} />
            </label>
            <Button disabled={busy} onClick={() => decide('approve')}>Release order</Button>
            <Button variant="ghost" disabled={busy} onClick={() => decide('hold')}>Keep on hold</Button>
            <Button variant="danger" disabled={busy} onClick={() => decide('cancel')}>Flag to cancel</Button>
          </div>
          <p className="mt-2 text-xs text-gray-500">“Flag to cancel” records the decision; cancel the order from the order page so the refund and restock follow the normal path.</p>
        </Card>
      )}
    </div>
  );
}
