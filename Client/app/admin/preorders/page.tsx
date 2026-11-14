"use client"
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { adminMarkBalancePaid, adminPreorders } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Stat, money, run, when } from '@/components/Admin/ui';

export default function Preorders() {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminPreorders();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load pre-orders' });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Pre-orders</h1>
        <p className="mt-1 text-sm text-gray-600">Orders sold before release. A balance is collected on the release date; staff can also mark it paid.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Open balances" value={data.totals.open} />
        <Stat label="Balance due" value={money(data.totals.balanceDue)} />
        <Stat label="Balances paid" value={data.totals.paid} />
      </div>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.preorders.length === 0 ? <Empty>No pre-orders yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Order</th><th>Customer</th><th>Release</th><th className="text-right">Total</th><th className="text-right">Deposit paid</th><th className="text-right">Balance</th><th>Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.preorders.map((o: any) => {
                const paid = !!o.balance_paid_at;
                return (
                  <tr key={o.orderid}>
                    <td className="py-2"><Link href={`/admin/orders/${o.orderid}`} className="text-primary-700 hover:underline">#{o.orderid}</Link><span className="block text-xs text-gray-500">{when(o.createdat)}</span></td>
                    <td><span className="block">{o.username}</span><span className="text-xs text-gray-500">{o.email}</span></td>
                    <td>{o.preorder_release_date ? new Date(o.preorder_release_date).toLocaleDateString() : '—'}</td>
                    <td className="text-right">{money(o.totalamount)}</td>
                    <td className="text-right">{money(o.deposit_paid)}</td>
                    <td className="text-right font-medium">{paid ? 'Paid' : money(o.balance_due)}</td>
                    <td><Badge value={o.orderstatus} />{o.balance_requested_at && !paid && <span className="block text-xs text-amber-700">Balance requested</span>}</td>
                    <td className="text-right">
                      {!paid && Number(o.balance_due) > 0 && (
                        <Button variant="ghost" onClick={async () => { if (confirm(`Mark the ${money(o.balance_due)} balance on order #${o.orderid} as paid?`) && await run(setMsg, () => adminMarkBalancePaid(o.orderid), 'Balance marked paid')) load(); }}>Mark balance paid</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
