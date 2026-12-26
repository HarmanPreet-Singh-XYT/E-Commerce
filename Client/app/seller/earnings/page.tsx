"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { sellerEarnings, sellerPayouts } from '@/app/api/seller';
import { Badge, Card, Empty, Notice, Pager, Stat, money, when } from '@/components/Admin/ui';

export default function SellerEarnings() {
  const [page, setPage] = useState(1);
  const [d, setD] = useState<any>(null);
  const [payouts, setPayouts] = useState<any[] | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await sellerEarnings({ page });
    if (r.status === 200) { setD(r.data); setError(null); } else setError(r.error ?? 'Could not load earnings');
  }, [page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    sellerPayouts().then(r => r.status === 200 ? setPayouts(r.data.payouts ?? []) : setPayoutError(r.error ?? 'Could not load payouts'));
  }, []);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Earnings & payouts</h1>
      {error && <Notice kind="error">{error}</Notice>}
      {d && <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Available" value={money(d.balance.available)} hint="ready to be paid out" />
          <Stat label="Pending" value={money(d.balance.pending)} hint={`until ${d.returnWindowDays} days after delivery`} />
          <Stat label="Paid out" value={money(d.balance.paidOut)} />
          <Stat label="Earned in total" value={money(d.balance.lifetime)} hint="after refunds" />
        </div>
        {d.balance.available < 0 && <Notice kind="error">A refund was issued after a payout, so the store is owed {money(-d.balance.available)}. It will be taken off your next payout.</Notice>}
        <p className="text-sm text-gray-600">The store pays out what is available on request or on its regular schedule, to the details on your <Link className="text-primary-700 hover:underline" href="/seller/profile">profile</Link>. Earnings become available {d.returnWindowDays} days after delivery, once the return window has passed.</p>
        <Card title="Per item">
          {d.lines.length === 0 ? <Empty>No sales yet.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Order</th><th className="pr-4">Item</th><th className="pr-4">Sale</th><th className="pr-4">Commission</th><th className="pr-4">Status</th><th className="text-right">You earn</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{d.lines.map((l: any) => (
                <tr key={l.orderitemid}><td className="py-2 pr-4"><Link className="text-primary-700 hover:underline" href={`/seller/orders/${l.orderid}`}>#{l.orderid}</Link></td>
                  <td className="max-w-xs truncate pr-4">{l.title} &times; {l.quantity}</td><td className="pr-4">{money(Number(l.unit_price) * l.quantity)}</td><td className="pr-4">{Number(l.commission_percent)}%</td>
                  <td className="pr-4">{l.orderstatus === 'Cancelled' || l.orderstatus === 'Failed' ? <Badge value="Cancelled" /> : l.orderstatus === 'Refunded' ? <Badge value="Refunded" /> : <Badge value={l.fulfilment_status === 'Pending' ? 'Pending' : l.fulfilment_status} />}{l.available_on && <div className="text-xs text-gray-500">available {when(l.available_on).split(',')[0]}</div>}</td>
                  <td className="text-right font-medium">{money(['Cancelled', 'Failed'].includes(l.orderstatus) ? 0 : l.earning_after_refunds)}</td></tr>
              ))}</tbody></table></div>
          )}
          <Pager page={page} total={d.total} limit={d.limit} onPage={setPage} />
        </Card>
      </>}
      <Card title="Payout history">
        {payoutError && <Notice kind="error">{payoutError}</Notice>}
        {payouts === null ? <Empty>Loading&hellip;</Empty> : payouts.length === 0 ? <Empty>No payouts yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Date</th><th className="pr-4">Method</th><th className="pr-4">Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{payouts.map(p => <tr key={p.payoutid}><td className="py-2 pr-4">{when(p.createdat)}</td><td className="pr-4">{p.method}</td><td className="pr-4 text-gray-600">{p.reference ?? '—'}</td><td className="text-right font-medium">{money(p.amount)}</td></tr>)}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
