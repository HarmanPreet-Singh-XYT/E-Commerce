"use client"
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminTransactions } from '@/app/api/admin';
import { Card, Empty, Notice, Pager, Stat, inputCls, money, when } from '@/components/Admin/ui';

export default function Payments() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await adminTransactions({ page, q: query || undefined, method: method || undefined });
    if (r.status === 200) setData(r.data); else setError(r.error ?? 'Could not load transactions');
  }, [page, query, method]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Payments &amp; transactions</h1>
          <p className="mt-1 text-sm text-gray-600">Every payment recorded against an order, with refunds and status.</p>
        </div>
        <Link href="/admin/finance" className="text-sm text-primary-700 hover:underline">Back to finance</Link>
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      {data && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Paid volume" value={money(data.totals.volume)} />
        <Stat label="Refunded" value={money(data.totals.refunded)} />
        <Stat label="Net collected" value={money(data.totals.net)} />
        <Stat label="Pending" value={data.totals.pending} hint="Cash on delivery not yet collected" />
      </div>}

      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search transactions" className={`${inputCls} w-72`} placeholder="Order, email or transaction id" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Payment method" className={inputCls} value={method} onChange={e => { setPage(1); setMethod(e.target.value); }}>
          <option value="">All methods</option>
          {['Card', 'Payment on Delivery', 'Gift Card'].map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>

      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.transactions.length === 0 ? <Empty>No transactions match.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Order</th><th>When</th><th>Customer</th><th>Method</th><th>Status</th><th className="text-right">Amount</th><th className="text-right">Refunded</th><th>Reference</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.transactions.map((t: any) => (
                <tr key={t.paymentid}>
                  <td className="py-2"><Link href={`/admin/orders/${t.orderid}`} className="text-primary-700 hover:underline">#{t.orderid}</Link></td>
                  <td>{when(t.createdat)}</td>
                  <td className="max-w-48 truncate">{t.email}</td>
                  <td>{t.paymentmethod}</td>
                  <td>{t.paymentstatus}</td>
                  <td className="text-right">{money(t.amount)} <span className="text-xs text-gray-400">{String(t.currency ?? '').toUpperCase()}</span></td>
                  <td className="text-right">{money(t.refunded_amount)}</td>
                  <td className="max-w-40 truncate text-xs text-gray-500">{t.transactionid}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
