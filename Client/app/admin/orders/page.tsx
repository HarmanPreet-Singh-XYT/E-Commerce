"use client"
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { adminOrders } from '@/app/api/admin';
import { Badge, Card, Empty, Notice, Pager, inputCls, money, when } from '@/components/Admin/ui';

const STATUSES = ['', 'Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Failed', 'Refunded'];

export default function AdminOrders() {
  const [page, setPage] = useState(1);
  const params = useSearchParams();
  // The header bell links here with ?status=Confirmed.
  const asked = params.get('status') ?? '';
  const [status, setStatus] = useState(STATUSES.includes(asked) ? asked : '');
  const initial = params.get('q') ?? '';
  const [q, setQ] = useState(initial);
  const [query, setQuery] = useState(initial);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await adminOrders({ page, status, q: query });
    if (r.status === 200) { setData(r.data); setError(null); } else setError(r.error ?? `Request failed (${r.status})`);
  }, [page, status, query]);
  useEffect(() => { load(); }, [load]);
  // A bell link or a typed URL can change the query while this page stays mounted.
  useEffect(() => { setStatus(STATUSES.includes(asked) ? asked : ''); setPage(1); if (initial) { setQ(initial); setQuery(initial); } }, [asked, initial]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold text-gray-900">Orders</h1><a href="/admin/export/orders" className="text-sm font-medium text-primary-700 hover:underline">Export CSV</a></div>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search orders" className={`${inputCls} w-72`} placeholder="Order #, email, name or tracking number" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Filter by status" className={inputCls} value={status} onChange={e => { setPage(1); setStatus(e.target.value); }}>
          {STATUSES.map(s => <option key={s} value={s}>{s || 'All statuses'}</option>)}
        </select>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.orders.length === 0 ? <Empty>No orders match.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr>
                <th className="py-2 pr-4">Order</th><th className="pr-4">Customer</th><th className="pr-4">Placed</th><th className="pr-4">Status</th>
                <th className="pr-4">Payment</th><th className="text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.orders.map((o: any) => (
                  <tr key={o.orderid} className="hover:bg-gray-50">
                    <td className="py-2 pr-4"><Link className="font-medium text-primary-700 hover:underline" href={`/admin/orders/${o.orderid}`}>#{o.orderid}</Link></td>
                    <td className="pr-4"><div>{o.username}</div><div className="text-xs text-gray-500">{o.email}</div></td>
                    <td className="pr-4 whitespace-nowrap">{when(o.createdat)}</td>
                    <td className="pr-4"><Badge value={o.orderstatus} /></td>
                    <td className="pr-4"><div>{o.paymentmethod}</div><Badge value={o.paymentstatus} /></td>
                    <td className="text-right font-medium">{money(o.totalamount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
