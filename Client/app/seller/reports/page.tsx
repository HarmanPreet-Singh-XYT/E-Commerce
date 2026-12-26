"use client"
import { useCallback, useEffect, useState } from 'react';
import { sellerReport } from '@/app/api/seller';
import { Card, Empty, Notice, Stat, inputCls, money } from '@/components/Admin/ui';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

export default function SellerReports() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(daysAgo(0));
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    const r = await sellerReport({ from, to });
    if (r.status === 200) setData(r.data); else { setData(null); setErr(r.data?.error ?? r.error ?? 'Could not load the report'); }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);
  const preset = (n: number) => { setFrom(daysAgo(n - 1)); setTo(daysAgo(0)); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Sales report</h1>
        <a href={`/seller/export?from=${from}&to=${to}`} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Download CSV</a>
      </div>
      <form className="flex flex-wrap items-end gap-3 text-sm text-gray-700" onSubmit={e => e.preventDefault()}>
        <label className="flex flex-col">From<input type="date" className={inputCls} value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
        <label className="flex flex-col">To<input type="date" className={inputCls} value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
        {[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'Year']].map(([n, l]) => <button key={n} type="button" onClick={() => preset(n as number)} className="rounded-full bg-gray-100 px-3 py-1 hover:bg-gray-200">{l}</button>)}
      </form>
      {err && <Notice kind="error">{err}</Notice>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Orders" value={data.totals.orders} /><Stat label="Items sold" value={data.totals.units} />
            <Stat label="Sales" value={money(data.totals.gross)} /><Stat label="Your earnings" value={money(data.totals.earned)} hint="after the store’s commission" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="By day">
              {data.byDay.length === 0 ? <Empty>No sales in this period.</Empty> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-1">Day</th><th>Orders</th><th>Items</th><th className="text-right">Sales</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">{data.byDay.map((d: any) => <tr key={d.day}><td className="py-1">{String(d.day).slice(0, 10)}</td><td>{d.orders}</td><td>{d.units}</td><td className="text-right">{money(d.gross)}</td></tr>)}</tbody></table></div>
              )}
            </Card>
            <Card title="Top products">
              {data.byProduct.length === 0 ? <Empty>No sales in this period.</Empty> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-1">Product</th><th>Items</th><th className="text-right">Sales</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">{data.byProduct.map((p: any) => <tr key={p.productid}><td className="max-w-[16rem] truncate py-1">{p.title}</td><td>{p.units}</td><td className="text-right">{money(p.gross)}</td></tr>)}</tbody></table></div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
