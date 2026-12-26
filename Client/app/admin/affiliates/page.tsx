"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  adminAffiliate, adminAffiliates, adminApproveAffiliateConversions, adminDecideAffiliate, adminPayAffiliate, adminSetAffiliateCommission,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, money, run, when } from '@/components/Admin/ui';

const badge = (s: string) => s === 'approved' || s === 'paid' ? 'Confirmed' : s === 'pending' ? 'Requested' : 'Cancelled';

export default function AdminAffiliates() {
  const [list, setList] = useState<any[] | null>(null);
  const [filter, setFilter] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [rate, setRate] = useState('');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState({ method: 'Bank transfer', reference: '', note: '' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminAffiliates(filter || undefined);
    if (r.status === 200) setList(r.data.affiliates); else setMsg({ kind: 'error', text: r.error ?? 'Could not load affiliates' });
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  const open = async (id: number) => {
    setDetail(null);
    const r = await adminAffiliate(id);
    if (r.status !== 200) return setMsg({ kind: 'error', text: r.error ?? 'Could not load that affiliate' });
    setDetail(r.data);
    setRate(r.data.affiliate.commission_percent === null ? '' : String(Number(r.data.affiliate.commission_percent)));
    setNote(r.data.affiliate.decision_note ?? '');
  };
  const act = async (fn: () => Promise<any>, ok: string) => {
    if (busy) return false;
    setBusy(true);
    const okDone = await run(setMsg, fn, ok);
    if (okDone && detail) await open(detail.affiliate.affiliateid);
    setBusy(false);
    await load();
    return okDone;
  };

  const a = detail?.affiliate;
  const stats = detail?.stats;
  const link = a ? `${typeof window === 'undefined' ? '' : window.location.origin}/?aff=${a.code}` : '';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Affiliates</h1>
        <p className="mt-1 text-sm text-gray-600">Approve applications, review tracked orders and record payouts. A commission is counted on a new customer’s first order and becomes payable when that order is paid or delivered.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="Applications" action={
        <select aria-label="Filter by status" className={inputCls} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All</option>
          {['pending', 'approved', 'suspended', 'rejected'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      }>
        {!list ? <Empty>Loading&hellip;</Empty> : list.length === 0 ? <Empty><p className="font-medium text-gray-700">No affiliates{filter ? ` with status “${filter}”` : ''} yet</p><p className="mt-1">People who apply to promote the store, and what they earn, appear here.</p></Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Person</th><th className="pr-4">Code</th><th className="pr-4">Status</th><th className="pr-4">Clicks</th><th className="pr-4">Orders</th><th className="pr-4">Earned</th><th className="pr-4">Paid</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((x: any) => (
                <tr key={x.affiliateid}>
                  <td className="py-2 pr-4"><div className="font-medium">{x.username}</div><div className="text-xs text-gray-500">{x.email}</div></td>
                  <td className="pr-4 font-mono text-xs">{x.code}</td>
                  <td className="pr-4"><Badge value={badge(x.status)} /><span className="ml-2 text-xs capitalize text-gray-500">{x.status}</span></td>
                  <td className="pr-4">{x.clicks}</td>
                  <td className="pr-4">{x.conversions}</td>
                  <td className="pr-4">{money(x.earned)}</td>
                  <td className="pr-4">{money(x.paid)}</td>
                  <td className="text-right"><Button variant="ghost" onClick={() => open(x.affiliateid)}>Details</Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>

      {detail && (
        <Card title={`${detail.affiliate.username} · ${detail.affiliate.code}`} action={<Button variant="ghost" onClick={() => setDetail(null)}>Close</Button>}>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div><div className="text-gray-500">Email</div><div>{detail.affiliate.email}</div></div>
            <div><div className="text-gray-500">Status</div><div className="capitalize">{detail.affiliate.status}{detail.affiliate.decided_at ? ` · decided ${when(detail.affiliate.decided_at)}` : ''}</div></div>
            <div><div className="text-gray-500">Applied</div><div>{when(detail.affiliate.applied_at)}</div></div>
            <div><div className="text-gray-500">Commission</div><div>{detail.affiliate.commission_percent === null ? 'Store default' : `${Number(detail.affiliate.commission_percent)}%`}</div></div>
            <div className="sm:col-span-2"><div className="text-gray-500">Payout details</div><div className="whitespace-pre-line">{detail.affiliate.payout_details || 'None given'}</div></div>
            <div className="sm:col-span-2"><div className="text-gray-500">Link</div><Link className="break-all text-primary-700 hover:underline" href={`/?aff=${encodeURIComponent(detail.affiliate.code)}`} target="_blank">{link}</Link></div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Clicks" value={stats.clicks} hint={`${stats.clicks30} in 30 days`} />
            <Stat label="Awaiting approval" value={stats.pending} />
            <Stat label="Ready to pay" value={money(stats.unpaid)} />
            <Stat label="Earned" value={money(stats.earned)} />
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-gray-100 pt-4">
            <label className="text-sm text-gray-700">Commission (%)<input type="number" min="0" max="100" step="0.01" className={`${inputCls} mt-1 block w-28`} value={rate} onChange={e => setRate(e.target.value)} placeholder="default" /></label>
            <Button disabled={busy} onClick={() => act(() => adminSetAffiliateCommission(a.affiliateid, rate === '' ? null : Number(rate)), 'Commission saved')}>Save rate</Button>
            <input aria-label="Decision note" className={`${inputCls} w-64`} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="Optional note to the applicant" />
            {a.status !== 'approved' && <Button disabled={busy} onClick={() => act(() => adminDecideAffiliate(a.affiliateid, { status: 'approved', note: note || undefined }), 'Affiliate approved')}>Approve</Button>}
            {a.status === 'pending' && <Button variant="danger" disabled={busy} onClick={() => act(() => adminDecideAffiliate(a.affiliateid, { status: 'rejected', note: note || undefined }), 'Application rejected')}>Reject</Button>}
            {a.status === 'approved' && <Button variant="danger" disabled={busy} onClick={() => act(() => adminDecideAffiliate(a.affiliateid, { status: 'suspended', note: note || undefined }), 'Affiliate suspended')}>Suspend</Button>}
            {stats.pending > 0 && <Button variant="ghost" disabled={busy} onClick={() => act(() => adminApproveAffiliateConversions(a.affiliateid), 'Pending orders approved')}>Approve pending orders</Button>}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Tracked orders</h3>
              {!detail.conversions.length ? <Empty>No orders yet.</Empty> : (
                <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Order</th><th className="pr-3">Goods</th><th className="pr-3">Commission</th><th className="pr-3">Status</th><th>When</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">{detail.conversions.map((c: any) => (
                    <tr key={c.conversionid}><td className="py-2 pr-3"><Link className="text-primary-700 hover:underline" href={`/admin/orders/${c.orderid}`}>#{c.orderid}</Link></td><td className="pr-3">{money(c.order_total)}</td><td className="pr-3">{money(c.commission)}</td><td className="pr-3"><Badge value={badge(c.status)} /> <span className="text-xs capitalize text-gray-500">{c.status}</span></td><td className="text-xs text-gray-500">{when(c.createdat)}</td></tr>
                  ))}</tbody></table></div>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Payouts</h3>
              {!detail.payouts.length ? <Empty>No payouts yet.</Empty> : (
                <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">Method</th><th className="pr-3">Reference</th><th className="text-right">Amount</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">{detail.payouts.map((p: any) => <tr key={p.payoutid}><td className="py-2 pr-3">{when(p.createdat)}</td><td className="pr-3">{p.method}</td><td className="pr-3 text-gray-600">{p.reference ?? '—'}</td><td className="text-right">{money(p.amount)}</td></tr>)}</tbody></table></div>
              )}
              <form className="mt-3 grid gap-2 sm:grid-cols-2" onSubmit={async e => {
                e.preventDefault();
                if (!confirm(`Record a payout of ${money(stats.unpaid)} to ${detail.affiliate.username}? Pay the affiliate first; this records it.`)) return;
                if (await act(() => adminPayAffiliate(a.affiliateid, { method: pay.method, reference: pay.reference || undefined, note: pay.note || undefined }), 'Payout recorded')) setPay({ ...pay, reference: '', note: '' });
              }}>
                <label className="text-sm text-gray-700">Method<input required className={`${inputCls} mt-1 w-full`} maxLength={40} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })} /></label>
                <label className="text-sm text-gray-700">Reference<input className={`${inputCls} mt-1 w-full`} maxLength={120} value={pay.reference} onChange={e => setPay({ ...pay, reference: e.target.value })} /></label>
                <label className="text-sm text-gray-700 sm:col-span-2">Note<input className={`${inputCls} mt-1 w-full`} maxLength={500} value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} /></label>
                <div className="sm:col-span-2"><Button disabled={busy || stats.unpaid <= 0}>Pay {money(stats.unpaid)}</Button><span className="ml-2 text-xs text-gray-500">Pays every approved, unpaid order.</span></div>
              </form>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
