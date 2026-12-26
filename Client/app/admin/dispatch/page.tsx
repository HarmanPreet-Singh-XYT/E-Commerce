"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adminAssignDelivery, adminDispatch, adminUpdateAssignment } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const badge = (s: string) => s === 'delivered' ? 'Confirmed' : s === 'failed' ? 'Cancelled' : s === 'picked_up' ? 'Requested' : 'Pending';

export default function AdminDispatch() {
  const [data, setData] = useState<any>(null);
  const [pick, setPick] = useState<Record<number, { rider: string; zone: string }>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminDispatch();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load dispatch' });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="text-2xl font-semibold text-gray-900">Dispatch</h1><p className="mt-1 text-sm text-gray-600">Assign open orders to approved riders. Cash on delivery is collected by the rider.</p></div><Link href="/admin/riders" className="text-sm text-primary-700 underline">Manage riders</Link></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Open orders">
        {!data ? <Empty>Loading&hellip;</Empty> : data.orders.length === 0 ? <Empty>No unassigned open orders.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Order</th><th className="pr-3">Customer</th><th className="pr-3">Address</th><th className="pr-3">Payment</th><th className="pr-3">Rider</th><th className="pr-3">Zone</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.orders.map((o: any) => (
              <tr key={o.orderid}><td className="py-2 pr-3"><Link className="text-primary-700 underline" href={`/admin/orders/${o.orderid}`}>#{o.orderid}</Link><div className="text-xs text-gray-500">{when(o.createdat)} · {o.units} item(s)</div></td><td className="pr-3">{o.username}<div className="text-xs text-gray-500">{o.email}</div></td><td className="max-w-56 pr-3 text-xs text-gray-600">{[o.addressline1, o.city, o.postalcode].filter(Boolean).join(', ')}</td><td className="pr-3">{o.paymentmethod}<div className="text-xs text-gray-500">{o.paymentstatus} · {money(o.totalamount)}</div></td><td className="pr-3"><select aria-label={`Rider for order ${o.orderid}`} className={inputCls} value={pick[o.orderid]?.rider ?? ''} onChange={e => setPick({ ...pick, [o.orderid]: { ...pick[o.orderid], rider: e.target.value, zone: pick[o.orderid]?.zone ?? '' } })}><option value="">Choose rider</option>{data.riders.map((r: any) => <option key={r.riderid} value={r.riderid}>{r.username}</option>)}</select></td><td className="pr-3"><select aria-label={`Zone for order ${o.orderid}`} className={inputCls} value={pick[o.orderid]?.zone ?? ''} onChange={e => setPick({ ...pick, [o.orderid]: { rider: pick[o.orderid]?.rider ?? '', zone: e.target.value } })}><option value="">No zone</option>{data.zones.map((z: any) => <option key={z.zoneid} value={z.zoneid}>{z.name}</option>)}</select></td><td className="text-right"><Button disabled={!pick[o.orderid]?.rider} onClick={async () => { if (await run(setMsg, () => adminAssignDelivery({ orderid: o.orderid, rider_id: Number(pick[o.orderid].rider), zone_id: pick[o.orderid].zone ? Number(pick[o.orderid].zone) : undefined }), 'Rider assigned')) load(); }}>Assign</Button></td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
      <Card title="Assignments">
        {!data ? <Empty>Loading&hellip;</Empty> : data.assignments.length === 0 ? <Empty>No deliveries assigned yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-3">Order</th><th className="pr-3">Rider</th><th className="pr-3">Status</th><th className="pr-3">Cash</th><th className="pr-3">Assigned</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.assignments.map((a: any) => (
              <tr key={a.assignmentid}><td className="py-2 pr-3"><Link className="text-primary-700 underline" href={`/admin/orders/${a.orderid}`}>#{a.orderid}</Link><div className="text-xs text-gray-500">{a.zone_name ?? 'no zone'}</div></td><td className="pr-3">{a.rider_name}<div className="text-xs text-gray-500">{a.rider_phone ?? ''}</div></td><td className="pr-3"><Badge value={badge(a.status)} /> <span className="text-xs capitalize text-gray-500">{a.status}</span></td><td className="pr-3">{money(a.cash_collected)} / {money(a.cash_due)}</td><td className="pr-3 text-xs text-gray-500">{when(a.assigned_at)}{a.delivered_at ? <div>delivered {when(a.delivered_at)}</div> : null}</td><td className="text-right"><select aria-label={`Status for ${a.assignmentid}`} className={inputCls} value={a.status} onChange={async e => { const next = e.target.value; if ((next === 'delivered' || next === 'failed') && !confirm(`Mark order #${a.orderid}'s delivery as ${next}?`)) return; if (await run(setMsg, () => adminUpdateAssignment(a.assignmentid, { status: next as any }), 'Delivery updated')) load(); }}><option value="assigned">assigned</option><option value="picked_up">picked up</option><option value="delivered">delivered</option><option value="failed">failed</option></select></td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
