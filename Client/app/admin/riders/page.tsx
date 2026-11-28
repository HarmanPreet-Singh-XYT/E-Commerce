"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adminCreateZone, adminDecideRider, adminDeleteZone, adminRiders, adminSetZoneActive, adminZones } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const badge = (s: string) => s === 'approved' ? 'Confirmed' : s === 'pending' ? 'Requested' : 'Cancelled';

export default function AdminRiders() {
  const [riders, setRiders] = useState<any[] | null>(null);
  const [zones, setZones] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [note, setNote] = useState('');
  const [z, setZ] = useState({ name: '', city: '', postal_prefix: '', fee: '0' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [r, zr] = await Promise.all([adminRiders(filter || undefined), adminZones()]);
    if (r.status === 200) setRiders(r.data.riders); else setMsg({ kind: 'error', text: r.error ?? 'Could not load riders' });
    if (zr.status === 200) setZones(zr.data.zones);
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="text-2xl font-semibold text-gray-900">Riders</h1><p className="mt-1 text-sm text-gray-600">Approve delivery riders, define zones and open the dispatch board.</p></div>
        <Link href="/admin/dispatch" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Dispatch board</Link>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Applications" action={<select aria-label="Filter" className={inputCls} value={filter} onChange={e => setFilter(e.target.value)}><option value="">All</option>{['pending', 'approved', 'suspended', 'rejected'].map(s => <option key={s} value={s}>{s}</option>)}</select>}>
        {!riders ? <Empty>Loading&hellip;</Empty> : riders.length === 0 ? <Empty>No riders yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Rider</th><th className="pr-4">Vehicle</th><th className="pr-4">Status</th><th className="pr-4">Delivered</th><th className="pr-4">Active</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{riders.map(r => (
              <tr key={r.riderid}><td className="py-2 pr-4">{r.username}<div className="text-xs text-gray-500">{r.email} · {r.phone ?? 'no phone'}</div></td><td className="pr-4">{r.vehicle ?? '—'}</td><td className="pr-4"><Badge label={r.status === 'approved' ? 'Approved' : r.status === 'pending' ? 'Pending' : undefined} value={badge(r.status)} /> <span className="text-xs capitalize text-gray-500">{r.status}</span></td><td className="pr-4">{r.delivered}</td><td className="pr-4">{r.active}</td><td className="space-x-2 text-right whitespace-nowrap">{r.status !== 'approved' && <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminDecideRider(r.riderid, 'approved', note || undefined), 'Rider approved')) load(); }}>Approve</Button>}{r.status === 'pending' && <Button variant="danger" onClick={async () => { if (await run(setMsg, () => adminDecideRider(r.riderid, 'rejected', note || undefined), 'Application rejected')) load(); }}>Reject</Button>}{r.status === 'approved' && <Button variant="danger" onClick={async () => { if (await run(setMsg, () => adminDecideRider(r.riderid, 'suspended', note || undefined), 'Rider suspended')) load(); }}>Suspend</Button>}</td></tr>
            ))}</tbody></table></div>
        )}
        <input aria-label="Decision note" className={`${inputCls} mt-3 w-full`} maxLength={500} placeholder="Optional note included in the rider's email" value={note} onChange={e => setNote(e.target.value)} />
      </Card>
      <Card title="Delivery zones">
        <form className="flex flex-wrap items-end gap-2" onSubmit={async e => { e.preventDefault(); if (await run(setMsg, () => adminCreateZone({ name: z.name.trim(), city: z.city.trim() || undefined, postal_prefix: z.postal_prefix.trim() || undefined, fee: Number(z.fee) || 0 }), 'Zone added')) { setZ({ name: '', city: '', postal_prefix: '', fee: '0' }); load(); } }}>
          <label className="text-sm text-gray-700">Name<input required maxLength={80} className={`${inputCls} mt-1 block w-40`} value={z.name} onChange={e => setZ({ ...z, name: e.target.value })} /></label>
          <label className="text-sm text-gray-700">City<input maxLength={80} className={`${inputCls} mt-1 block w-36`} value={z.city} onChange={e => setZ({ ...z, city: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Postal prefix<input maxLength={12} className={`${inputCls} mt-1 block w-28`} value={z.postal_prefix} onChange={e => setZ({ ...z, postal_prefix: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Fee<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 block w-28`} value={z.fee} onChange={e => setZ({ ...z, fee: e.target.value })} /></label>
          <Button>Add zone</Button>
        </form>
        {zones.length === 0 ? <Empty>No zones yet.</Empty> : <ul className="mt-3 divide-y divide-gray-100 text-sm">{zones.map(z => <li key={z.zoneid} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{z.name}{z.city ? ` · ${z.city}` : ''}{z.postal_prefix ? ` · ${z.postal_prefix}*` : ''} · {money(z.fee)} <span className="text-xs text-gray-500">{z.active ? 'active' : 'off'}</span></span><span className="space-x-2"><Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetZoneActive(z.zoneid, !z.active), z.active ? 'Zone turned off' : 'Zone turned on')) load(); }}>{z.active ? 'Turn off' : 'Turn on'}</Button><Button variant="danger" onClick={async () => { if (confirm(`Delete ${z.name}?`) && await run(setMsg, () => adminDeleteZone(z.zoneid), 'Zone deleted')) load(); }}>Delete</Button></span></li>)}</ul>}
      </Card>
    </div>
  );
}
