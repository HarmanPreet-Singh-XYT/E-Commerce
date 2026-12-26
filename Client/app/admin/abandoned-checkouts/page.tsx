"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAbandonedCheckouts, adminDismissAbandoned, adminRemindAbandoned } from '@/app/api/admin';
import { Button, Card, Empty, Notice, Stat, money, run, when } from '@/components/Admin/ui';

export default function AbandonedCheckouts() {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminAbandonedCheckouts();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load abandoned checkouts' });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Abandoned checkouts</h1>
        <p className="mt-1 text-sm text-gray-600">Customers who reached payment but did not finish. Reminders only go to people who opted in to marketing email.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Open" value={data.open} />
        <Stat label="Potential revenue" value={money(data.potential)} hint="Subtotals of open checkouts" />
        <Stat label="Recovered" value={data.recovered} hint="Last 90 days" />
      </div>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.checkouts.length === 0 ? <Empty>No abandoned checkouts.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Customer</th><th>Items</th><th>Value</th><th>Last activity</th><th>Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.checkouts.map((c: any) => {
                const items = Array.isArray(c.items) ? c.items : [];
                const units = items.reduce((n: number, i: any) => n + Number(i.quantity ?? 0), 0);
                return (
                  <tr key={c.id}>
                    <td className="py-2"><span className="block">{c.username ?? 'Guest'}</span><span className="text-xs text-gray-500">{c.email ?? ''}</span></td>
                    <td>{units || items.length || '—'}</td>
                    <td>{money(c.subtotal)}</td>
                    <td>{when(c.last_activity)}</td>
                    <td>{c.status === 'open' ? 'Open' : c.status === 'recovered' ? 'Recovered' : 'Dismissed'}</td>
                    <td className="space-x-2 whitespace-nowrap">
                      {c.status === 'open' && <>
                        <Button variant="ghost" onClick={async () => { if (confirm(`Send a reminder email for this checkout${c.email ? ` to ${c.email}` : ''}? Only opted-in customers receive it.`) && await run(setMsg, () => adminRemindAbandoned(c.id), 'Reminder queued')) load(); }}>Send reminder</Button>
                        <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminDismissAbandoned(c.id), 'Dismissed')) load(); }}>Dismiss</Button>
                      </>}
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
