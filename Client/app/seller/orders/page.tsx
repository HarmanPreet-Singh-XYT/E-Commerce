"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { sellerOrders } from '@/app/api/seller';
import { Badge, Card, Empty, Notice, Pager, money, when } from '@/components/Admin/ui';

const TABS = ['', 'To ship', 'Shipped', 'Delivered', 'Cancelled'] as const;

export default function SellerOrders() {
  const [status, setStatus] = useState('');
  const [statusReady, setStatusReady] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); if (s && (TABS as readonly string[]).includes(s)) setStatus(s); setStatusReady(true); }, []);
  const load = useCallback(async () => {
    if (!statusReady) return;
    setData(null);
    const r = await sellerOrders({ page, status: status || undefined });
    if (r.status === 200) { setData(r.data); setError(null); } else setError(r.error ?? 'Could not load orders');
  }, [page, status, statusReady]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Orders</h1>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map(t => <button key={t} role="tab" aria-selected={status === t} onClick={() => { setPage(1); setStatus(t); }} className={`rounded-md px-3 py-1.5 text-sm font-medium ${status === t ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{t || 'All'}</button>)}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.orders.length === 0 ? <Empty>No orders here.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Placed</th><th className="pr-4">Items</th><th className="pr-4">Payment</th><th className="pr-4">Your items</th><th className="text-right">Your earnings</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.orders.map((o: any) => (
              <tr key={o.orderid}>
                <td className="py-2 pr-4"><Link className="font-medium text-primary-700 hover:underline" href={`/seller/orders/${o.orderid}`}>#{o.orderid}</Link></td>
                <td className="whitespace-nowrap pr-4">{when(o.createdat)}</td><td className="pr-4">{o.units}</td>
                <td className="pr-4 text-gray-600">{o.paymentmethod}</td>
                <td className="pr-4"><Badge value={o.fulfilment === 'To ship' ? 'Pending' : o.fulfilment} /> <span className="text-xs text-gray-500">{o.fulfilment}</span></td>
                <td className="text-right font-medium">{money(o.earning)}</td>
              </tr>
            ))}</tbody></table></div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
