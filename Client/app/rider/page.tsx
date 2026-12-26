"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { riderMe, riderUpdateAssignment } from '@/app/api/rider';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const badge = (s: string) => s === 'delivered' ? 'Confirmed' : s === 'failed' ? 'Cancelled' : s === 'picked_up' ? 'Requested' : 'Pending';

export default function RiderDashboard() {
  const [data, setData] = useState<any>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cash, setCash] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const r = await riderMe();
    if (r.status === 401) setSignedOut(true);
    else if (r.status === 200) setData(r.data);
    else { setFailed(true); setMsg({ kind: 'error', text: r.error ?? 'Could not load your deliveries' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (signedOut) return <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6"><Card title="Sign in"><Link href="/sign-in?next=/rider" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link></Card></main>;
  if (!data && failed) return <main className="p-6"><Card title="Could not load deliveries"><p role="alert" className="text-sm text-red-700">{msg?.text}</p><Button className="mt-3" onClick={load}>Try again</Button></Card></main>;
  if (!data) return <main className="p-6 text-sm text-gray-500">Loading&hellip;</main>;
  if (!data.rider) return <main className="p-6"><Card title="Become a rider"><Link href="/become-a-rider" className="text-primary-700 underline">Apply to deliver</Link></Card></main>;
  if (data.rider.status !== 'approved') return <main className="p-6"><Card title="Rider account"><p className="text-sm capitalize text-gray-700">{data.rider.status}. <Link href="/become-a-rider" className="text-primary-700 underline">Details</Link></p></Card></main>;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 dark:bg-gray-950">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Deliveries</h1><Link href="/become-a-rider" className="text-sm text-primary-700 underline">Account</Link></div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <Card title="Your assignments">
          {data.assignments.length === 0 ? <Empty>No deliveries assigned yet.</Empty> : (
            <div className="space-y-3">
              {data.assignments.map((a: any) => (
                <div key={a.assignmentid} className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><span className="font-medium">Order #{a.orderid}</span> <Badge value={badge(a.status)} /> <span className="text-xs capitalize text-gray-500">{a.status}</span></div><div className="text-xs text-gray-500">{when(a.assigned_at)}</div></div>
                  <p className="mt-1 text-gray-700 dark:text-gray-300">{a.ship_name} · {a.ship_phone}<br />{[a.addressline1, a.addressline2, a.city, a.state, a.postalcode].filter(Boolean).join(', ')}</p>
                  <p className="mt-1 text-xs text-gray-500">{a.paymentmethod} · order {money(a.totalamount)} · cash due {money(a.cash_due)}</p>
                  {a.status !== 'delivered' && a.status !== 'failed' && (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="flex flex-col whitespace-nowrap text-xs text-gray-600">Cash collected<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-32`} value={cash[a.assignmentid] ?? String(a.cash_due)} onChange={e => setCash({ ...cash, [a.assignmentid]: e.target.value })} /></label>
                      {a.status === 'assigned' && <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => riderUpdateAssignment(a.assignmentid, { status: 'picked_up' }), 'Marked as picked up')) load(); }}>Picked up</Button>}
                      {a.status === 'picked_up' && <Button onClick={async () => { if (await run(setMsg, () => riderUpdateAssignment(a.assignmentid, { status: 'delivered', cash_collected: Number(cash[a.assignmentid] ?? a.cash_due) }), 'Delivery completed')) load(); }}>Delivered</Button>}
                      <Button variant="danger" onClick={async () => { if (confirm('Mark this delivery as failed?') && await run(setMsg, () => riderUpdateAssignment(a.assignmentid, { status: 'failed' }), 'Delivery marked failed')) load(); }}>Failed</Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}
