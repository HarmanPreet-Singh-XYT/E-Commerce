"use client"
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminFinanceInventory, adminFinanceOverview, adminReceivables } from '@/app/api/admin';
import { Card, Empty, Notice, Stat, inputCls, money } from '@/components/Admin/ui';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

export default function FinanceOverview() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [d, setD] = useState<any>(null);
  const [inv, setInv] = useState<any>(null);
  const [rec, setRec] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [o, i, r] = await Promise.all([adminFinanceOverview(from, to), adminFinanceInventory(), adminReceivables()]);
    if (o.status === 200) setD(o.data); else setD(null);
    if (i.status === 200) setInv(i.data); else setInv({ error: i.error ?? 'Could not load stock' });
    if (r.status === 200) setRec(r.data); else setRec({ error: r.error ?? 'Could not load receivables' });
    const errs = [o.status !== 200 ? (o.error ?? 'Could not load finance') : null, i.status !== 200 ? (i.error ?? 'Could not load stock') : null, r.status !== 200 ? (r.error ?? 'Could not load receivables') : null].filter(Boolean);
    if (errs.length) setError(errs.join(' · '));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Finance</h1>
          <p className="mt-1 text-sm text-gray-600">Income, the cost of goods, spending and profit for a date range.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="text-gray-700">From<input type="date" className={`${inputCls} ml-2`} value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
          <label className="text-gray-700">To<input type="date" className={`${inputCls} ml-2`} value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
          <Link href="/admin/finance/reports" className="rounded-md border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">Reports &amp; CSV</Link>
        </div>
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      {!d && error ? <button type="button" onClick={load} className="rounded-lg border border-primary-600 px-4 py-2 text-sm font-medium text-primary-700 hover:bg-gray-50">Try again</button> : !d ? <Empty>Loading&hellip;</Empty> : <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Income" value={money(d.income)} hint={`${d.orders} order${d.orders === 1 ? '' : 's'} · ${money(d.refunded)} refunded`} />
          <Stat label="Cost of goods" value={money(d.cogs)} hint="Frozen on each item when it sold" />
          <Stat label="Gross profit" value={money(d.grossProfit)} hint={d.income > 0 ? `${Math.round((d.grossProfit / d.income) * 100)}% margin` : undefined} />
          <Stat label="Net profit" value={money(d.netProfit)} hint={`After ${money(d.expenses)} of expenses`} />
        </div>

        {d.withoutCostPercent > 0 && (
          <Notice kind="error">
            {d.withoutCostPercent}% of items sold have no cost recorded, so profit is understated. Add a cost per item under a product&rsquo;s Inventory &amp; cost card.
          </Notice>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Daily income">
            {d.daily.length === 0 ? <Empty>No orders in this range.</Empty> : (
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Day</th><th>Orders</th><th className="text-right">Income</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {d.daily.map((r: any) => <tr key={r.day}><td className="py-2">{new Date(r.day).toLocaleDateString()}</td><td>{r.orders}</td><td className="text-right">{money(r.income)}</td></tr>)}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Stock at cost" action={<Link href="/admin/products" className="text-sm text-primary-700 hover:underline">Products</Link>}>
            {!inv ? <Empty>Loading&hellip;</Empty> : (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-gray-500">Units on hand</dt><dd className="text-lg font-semibold">{inv.units}</dd></div>
                <div><dt className="text-gray-500">Value at cost</dt><dd className="text-lg font-semibold">{money(inv.value)}</dd></div>
                <div><dt className="text-gray-500">Products</dt><dd className="text-lg font-semibold">{inv.products}</dd></div>
                <div><dt className="text-gray-500">Without a cost</dt><dd className="text-lg font-semibold">{inv.withoutCost}</dd></div>
                {inv.negative > 0 && <div className="col-span-2 text-red-700">Stock below zero on {inv.negative} product{inv.negative === 1 ? '' : 's'}.</div>}
              </dl>
            )}
          </Card>
        </div>

        <Card title="Vendor receivables" action={<Link href="/admin/sellers" className="text-sm text-primary-700 hover:underline">Sellers</Link>}>
          {!rec ? <Empty>Loading&hellip;</Empty> : (
            <>
              <div className="mb-3 grid gap-3 sm:grid-cols-3">
                <Stat label="Owed to vendors" value={money(rec.totals.owed)} />
                <Stat label="Commission earned" value={money(rec.totals.commission)} />
                <Stat label="Already paid" value={money(rec.totals.paid)} />
              </div>
              {rec.sellers.length === 0 ? <Empty>No vendor sales yet.</Empty> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Vendor</th><th>Orders</th><th>Gross</th><th>Earnings</th><th>Paid</th><th className="text-right">Owed</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {rec.sellers.map((s: any) => <tr key={s.seller_id}><td className="py-2">{s.company_name}</td><td>{s.orders}</td><td>{money(s.gross)}</td><td>{money(s.earnings)}</td><td>{money(s.paid)}</td><td className="text-right font-medium">{money(s.owed)}</td></tr>)}
                  </tbody>
                </table></div>
              )}
            </>
          )}
        </Card>
      </>}

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/admin/expenses" className="rounded-md border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">Expenses</Link>
        <Link href="/admin/payments" className="rounded-md border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">Payments &amp; transactions</Link>
      </div>
    </div>
  );
}
