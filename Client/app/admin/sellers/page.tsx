"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adminCreateItem, adminDeleteItem, adminList } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const STATUS_BADGE: Record<string, string> = { pending: 'Pending', approved: 'Confirmed', suspended: 'Cancelled', rejected: 'Failed', closed: 'Cancelled' };

export default function AdminSellers() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [label, setLabel] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await adminList('sellers');
    if (r.status === 200) setRows(r.data.sellers); else setMsg({ kind: 'error', text: r.error ?? 'Could not load sellers' });
  }, []);
  useEffect(() => { load(); }, [load]);
  const pending = rows?.filter(r => r.status === 'pending').length ?? 0;
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Sellers</h1>
        <p className="mt-1 text-sm text-gray-600">Sellers with an account apply on the <Link className="text-primary-700 hover:underline" href="/sell" target="_blank">/sell</Link> page, and you approve them here. Approved sellers list their own products, ship their own orders and earn after the store’s commission.</p></div>
      {pending > 0 && <Notice kind="ok">{pending} application{pending === 1 ? '' : 's'} waiting for a decision.</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!rows ? <Empty>Loading&hellip;</Empty> : rows.length === 0 ? <Empty>No sellers yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Seller</th><th className="pr-4">Status</th><th className="pr-4">Commission</th><th className="pr-4">Products</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{rows.map(r => (
              <tr key={r.seller_id}>
                <td className="py-2 pr-4"><Link className="font-medium text-primary-700 hover:underline" href={`/admin/sellers/${r.seller_id}`}>{r.company_name}</Link><div className="text-xs text-gray-500">{[r.name, r.email].filter(Boolean).join(' · ')}</div></td>
                <td className="pr-4">{r.has_account ? <><Badge value={STATUS_BADGE[r.status]} /> <span className="text-xs text-gray-500 capitalize">{r.status}</span></> : <span className="text-xs text-gray-500">Label only (no account)</span>}</td>
                <td className="pr-4">{r.has_account ? (r.commission_percent === null ? 'Store default' : `${Number(r.commission_percent)}%`) : '—'}</td>
                <td className="pr-4">{r.products}</td>
                <td className="whitespace-nowrap text-right"><Link className="mr-2 text-sm text-primary-700 hover:underline" href={`/admin/sellers/${r.seller_id}`}>Manage</Link>
                  {!r.has_account && <Button variant="danger" onClick={async () => { if (confirm(`Delete ${r.company_name}?`) && await run(setMsg, () => adminDeleteItem('sellers', r.seller_id), 'Seller deleted')) load(); }}>Delete</Button>}</td>
              </tr>
            ))}</tbody></table></div>
        )}
      </Card>
      <Card title="Add a label-only seller">
        <p className="mb-3 text-sm text-gray-600">For products you source yourself but want to show a “By …” name on. They have no login and earn nothing.</p>
        <form className="flex gap-2" onSubmit={async e => { e.preventDefault(); if (await run(setMsg, () => adminCreateItem('sellers', { company_name: label }), 'Seller added')) { setLabel(''); load(); } }}>
          <input required minLength={1} maxLength={255} aria-label="Company name" className={`${inputCls} w-72`} placeholder="Company name" value={label} onChange={e => setLabel(e.target.value)} /><Button>Add</Button>
        </form>
      </Card>
    </div>
  );
}
