"use client"
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminFinanceReports } from '@/app/api/admin';
import { Card, Empty, Notice, Stat, inputCls, money } from '@/components/Admin/ui';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

export default function FinanceReports() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await adminFinanceReports(from, to);
    if (r.status === 200) { setData(r.data); setError(null); } else setError(r.error ?? 'Could not build the report');
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const totals = (data?.rows ?? []).reduce((t: any, r: any) => ({
    income: t.income + r.income, cogs: t.cogs + r.cogs, expenses: t.expenses + r.expenses, profit: t.profit + r.profit,
  }), { income: 0, cogs: 0, expenses: 0, profit: 0 });

  const download = () => {
    const rows = data?.rows ?? [];
    const csv = [['day', 'income', 'cogs', 'expenses', 'profit'], ...rows.map((r: any) => [r.day, r.income.toFixed(2), r.cogs.toFixed(2), r.expenses.toFixed(2), r.profit.toFixed(2)])]
      .map(row => row.map((v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `finance-${from}-to-${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Profit &amp; loss</h1>
          <p className="mt-1 text-sm text-gray-600">Day by day: sales, cost of goods, expenses and profit.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="text-gray-700">From<input type="date" className={`${inputCls} ml-2`} value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
          <label className="text-gray-700">To<input type="date" className={`${inputCls} ml-2`} value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
          <button onClick={download} disabled={!data} className="rounded-md border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">Download CSV</button>
          <Link href="/admin/finance" className="text-primary-700 hover:underline">Back</Link>
        </div>
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      {data && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Income" value={money(totals.income)} />
        <Stat label="Cost of goods" value={money(totals.cogs)} />
        <Stat label="Expenses" value={money(totals.expenses)} />
        <Stat label="Profit" value={money(totals.profit)} />
      </div>}

      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.rows.length === 0 ? <Empty>Nothing recorded in this range.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Day</th><th className="text-right">Income</th><th className="text-right">Cost of goods</th><th className="text-right">Expenses</th><th className="text-right">Profit</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.rows.map((r: any) => (
                <tr key={r.day}>
                  <td className="py-2">{new Date(r.day).toLocaleDateString()}</td>
                  <td className="text-right">{money(r.income)}</td>
                  <td className="text-right">{money(r.cogs)}</td>
                  <td className="text-right">{money(r.expenses)}</td>
                  <td className={`text-right font-medium ${r.profit < 0 ? 'text-red-600' : ''}`}>{money(r.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
