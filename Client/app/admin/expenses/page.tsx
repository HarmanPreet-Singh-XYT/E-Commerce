"use client"
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminCreateExpense, adminDeleteExpense, adminFinanceExpenses } from '@/app/api/admin';
import { Button, Card, Empty, Notice, Pager, inputCls, money, run } from '@/components/Admin/ui';

const blank = { category: '', description: '', amount: '', spentOn: new Date().toISOString().slice(0, 10) };
const CATEGORIES = ['Rent', 'Salaries', 'Advertising', 'Shipping supplies', 'Software', 'Utilities', 'Other'];

export default function Expenses() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminFinanceExpenses(page);
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load expenses' });
  }, [page]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminCreateExpense({ category: f.category.trim(), description: f.description.trim() || undefined, amount: Number(f.amount), spentOn: f.spentOn || undefined }), 'Expense recorded');
    if (ok) { setF({ ...blank, category: f.category }); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Expenses</h1>
          <p className="mt-1 text-sm text-gray-600">Manual business costs that profit reporting subtracts. Amounts are in the store currency.</p>
        </div>
        <Link href="/admin/finance" className="text-sm text-primary-700 hover:underline">Back to finance</Link>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="Record an expense">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm text-gray-700">Category
            <input required list="expense-categories" maxLength={60} className={`${inputCls} mt-1 w-full`} value={f.category} onChange={e => setF({ ...f, category: e.target.value })} placeholder="Rent" />
            <datalist id="expense-categories">{CATEGORIES.map(c => <option key={c} value={c} />)}</datalist>
          </label>
          <label className="text-sm text-gray-700">Description<input maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="Optional" /></label>
          <label className="text-sm text-gray-700">Amount<input required type="number" min="0.01" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Date<input type="date" className={`${inputCls} mt-1 w-full`} value={f.spentOn} onChange={e => setF({ ...f, spentOn: e.target.value })} /></label>
          <div className="flex items-end"><Button disabled={busy}>Add expense</Button></div>
        </form>
      </Card>

      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.expenses.length === 0 ? <Empty>No expenses recorded yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Date</th><th>Category</th><th>Description</th><th className="text-right">Amount</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.expenses.map((x: any) => (
                <tr key={x.expenseid}>
                  <td className="py-2">{new Date(x.spent_on).toLocaleDateString()}</td>
                  <td className="font-medium">{x.category}</td>
                  <td className="text-gray-600">{x.description ?? ''}</td>
                  <td className="text-right">{money(x.amount)}</td>
                  <td className="text-right"><Button variant="ghost" onClick={async () => { if (confirm(`Delete this ${x.category} expense?`) && await run(setMsg, () => adminDeleteExpense(x.expenseid), 'Expense deleted')) load(); }}>Delete</Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {data && <Pager page={page} total={data.total ?? data.expenses.length} limit={data.limit ?? 50} onPage={setPage} />}
      </Card>
    </div>
  );
}
