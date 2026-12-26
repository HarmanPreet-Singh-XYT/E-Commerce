"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCreateSettlement, adminSetSettlementStatus, adminSettlement, adminSettlements } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

export default function Settlements() {
  const [runs, setRuns] = useState<any[] | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [viaStripe, setViaStripe] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminSettlements();
    if (r.status === 200) setRuns(r.data.runs); else setMsg({ kind: 'error', text: r.error ?? 'Could not load settlements' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminCreateSettlement({ from, to }), 'Settlement run created');
    if (ok) await load();
    setBusy(false);
  };

  const open = async (id: number) => {
    setDetail(null);
    const r = await adminSettlement(id);
    if (r.status === 200) setDetail(r.data);
    else setMsg({ kind: 'error', text: r.error ?? 'Could not load that settlement run' });
  };

  const downloadCsv = () => {
    if (!detail) return;
    const rows = [['seller', 'items', 'amount'], ...detail.sellers.map((s: any) => [s.company_name, String(s.items), Number(s.amount).toFixed(2)])];
    const csv = rows.map(row => row.map((v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `settlement-${detail.run.runid}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Settlements</h1>
        <p className="mt-1 text-sm text-gray-600">Batch payouts of mature seller earnings. An item can only be settled once; cancelling a run releases it.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="New settlement run">
        <form onSubmit={create} className="flex flex-wrap items-end gap-3 text-sm">
          <label className="text-gray-700">From<input type="date" required className={`${inputCls} ml-2`} value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
          <label className="text-gray-700">To<input type="date" required className={`${inputCls} ml-2`} value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
          <Button disabled={busy}>Gather earnings</Button>
          <p className="text-xs text-gray-500">Only delivered items past their return window are included.</p>
        </form>
      </Card>

      {detail && (
        <Card title={`Run #${detail.run.runid} · ${detail.run.status}`} action={<div className="flex gap-2"><Button variant="ghost" onClick={downloadCsv}>Download CSV</Button><Button variant="ghost" onClick={() => setDetail(null)}>Close</Button></div>}>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Seller</th><th>Items</th><th className="text-right">Amount</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {detail.sellers.map((s: any) => <tr key={s.seller_id}><td className="py-2">{s.company_name}</td><td>{s.items}</td><td className="text-right">{money(s.amount)}</td></tr>)}
            </tbody>
          </table></div>
        </Card>
      )}

      <Card title="Settlement runs" action={<label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={viaStripe} onChange={e => setViaStripe(e.target.checked)} /> Pay through Stripe</label>}>
        {!runs ? <Empty>Loading&hellip;</Empty> : runs.length === 0 ? <Empty>No settlement runs yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Run</th><th>Period</th><th>Items</th><th>Sellers</th><th className="text-right">Total</th><th>Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {runs.map(r => (
                <tr key={r.runid}>
                  <td className="py-2">#{r.runid}<span className="block text-xs text-gray-500">{when(r.createdat)}</span></td>
                  <td>{new Date(r.period_start).toLocaleDateString()} – {new Date(r.period_end).toLocaleDateString()}</td>
                  <td>{r.items}</td><td>{r.sellers}</td>
                  <td className="text-right">{money(r.total)}</td>
                  <td><Badge value={r.status === 'paid' ? 'Delivered' : r.status === 'cancelled' ? 'Cancelled' : 'Requested'} /> <span className="text-xs text-gray-500">{r.status}</span></td>
                  <td className="space-x-2 whitespace-nowrap text-right">
                    <Button variant="ghost" onClick={() => open(r.runid)}>Details</Button>
                    {r.status === 'draft' && <>
                      <Button onClick={async () => { if (confirm(viaStripe ? `Send run #${r.runid} through Stripe?` : `Mark run #${r.runid} paid and record the payouts?`) && await run(setMsg, () => adminSetSettlementStatus(r.runid, 'paid', viaStripe), 'Run paid')) load(); }}>Mark paid</Button>
                      <Button variant="ghost" onClick={async () => { if (confirm(`Cancel run #${r.runid}? Its items go back to the pool.`) && await run(setMsg, () => adminSetSettlementStatus(r.runid, 'cancelled'), 'Run cancelled')) load(); }}>Cancel</Button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
