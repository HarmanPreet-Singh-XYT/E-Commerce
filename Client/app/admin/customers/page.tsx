"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCustomers } from '@/app/api/admin';
import { Badge, Card, Empty, Notice, Pager, inputCls, money, when } from '@/components/Admin/ui';

export default function AdminCustomers() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await adminCustomers({ page, q: query });
    if (r.status === 200) { setData(r.data); setError(null); } else setError(r.error ?? 'Could not load customers');
  }, [page, query]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Customers</h1>
        <a href="/admin/export/customers" className="text-sm font-medium text-primary-700 hover:underline">Export CSV</a>
      </div>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search customers" className={`${inputCls} w-72`} placeholder="Name or email" value={q} onChange={e => setQ(e.target.value)} />
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.customers.length === 0 ? <Empty>No customers match.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Customer</th><th className="pr-4">Joined</th><th className="pr-4">Email</th><th className="pr-4">Orders</th><th className="pr-4 text-right">Spent</th><th>Last order</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.customers.map((c: any) => (
                <tr key={c.userid}>
                  <td className="py-2 pr-4"><a className="font-medium text-primary-700 hover:underline" href={`/admin/customers/${c.userid}`}>{c.username}</a>{c.role === 'admin' && <span className="ml-2"><Badge value="Processing" /></span>}<div className="text-xs text-gray-500">{c.email}</div></td>
                  <td className="pr-4 whitespace-nowrap">{new Date(c.createdat).toLocaleDateString()}</td>
                  <td className="pr-4"><Badge value={c.verified ? 'Confirmed' : 'Pending'} /> <span className="text-xs text-gray-500">{c.verified ? 'Confirmed' : 'Unconfirmed'}</span></td>
                  <td className="pr-4">{c.orders}</td>
                  <td className="pr-4 text-right font-medium">{money(c.spent)}</td>
                  <td className="whitespace-nowrap text-gray-600">{c.last_order ? when(c.last_order) : '—'}</td>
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
