import { adminOverview, adminStats } from '@/app/api/admin';
import { Badge, Card, Stat } from '@/components/Admin/ui';
import { baseMoney as money } from '@/components/Admin/format';
import Link from 'next/link';

const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']] as const;
// One colour per status, used by the donut and its legend alike.
const STATUS_COLOURS: Record<string, string> = {
  Pending: '#9ca3af', Confirmed: '#3b82f6', Processing: '#6366f1', Shipped: '#f59e0b', Delivered: '#22c55e',
  Cancelled: '#ef4444', Failed: '#b91c1c', Refunded: '#a855f7', 'Partially Refunded': '#c084fc',
};

/** "▲ 12% vs the 30 days before", or "new" when the earlier period had nothing to compare to. */
const trend = (now: number, before: number, days: number) => {
  const span = days === 365 ? 'the 12 months before' : `the ${days} days before`;
  if (before === 0) return now === 0 ? `no change vs ${span}` : `up from none in ${span}`;
  const p = Math.round(((now - before) / before) * 100);
  return `${p > 0 ? '▲' : p < 0 ? '▼' : '•'} ${Math.abs(p)}% vs ${span}`;
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const asked = Number((await searchParams).days);
  const days = RANGES.some(([d]) => d === asked) ? asked : 30;
  const [res, ov] = await Promise.all([adminStats(), adminOverview(days)]);
  if (res.status !== 200) return <p className="text-sm text-red-600">Could not load stats ({res.error ?? res.status}).</p>;
  if (ov.status !== 200) return <p className="text-sm text-red-600">Could not load the overview ({ov.error ?? ov.status}).</p>;
  const s = res.data;
  const o = ov.data;
  const cur = o.current, prev = o.previous;
  const max = Math.max(1, ...o.daily.map((d: any) => d.revenue));
  const statusTotal = o.byStatus.reduce((n: number, r: any) => n + r.count, 0);
  let acc = 0;
  const donut = o.byStatus.map((r: any) => {
    const from = (acc / Math.max(1, statusTotal)) * 360; acc += r.count;
    return `${STATUS_COLOURS[r.status] ?? '#6b7280'} ${from}deg ${(acc / Math.max(1, statusTotal)) * 360}deg`;
  }).join(', ');
  const topMax = Math.max(1, ...o.topProducts.map((p: any) => p.units));
  const methodTotal = o.byMethod.reduce((n: number, r: any) => n + r.count, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Dashboard</h1>
        <nav aria-label="Date range" className="inline-flex overflow-hidden rounded-md border border-gray-300 text-sm">
          {RANGES.map(([d, label]) => (
            <Link key={d} href={d === 30 ? '/admin' : `/admin?days=${d}`} aria-current={d === days ? 'true' : undefined}
              className={`px-3 py-1.5 ${d === days ? 'bg-primary-600 font-medium text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label}</Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Revenue" value={money(cur.revenue)} hint={trend(cur.revenue, prev.revenue, days)} />
        <Stat label="Orders" value={cur.orders} hint={trend(cur.orders, prev.orders, days)} />
        <Stat label="Average order" value={money(cur.average)} hint={trend(cur.average, prev.average, days)} />
        <Stat label="New customers" value={cur.newCustomers} hint={trend(cur.newCustomers, prev.newCustomers, days)} />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-5">
        <Stat label="All-time net revenue" value={money(s.revenue.net)} hint={`${s.revenue.orders} orders, ${money(s.revenue.refunded)} refunded`} />
        <Stat label="Customers" value={s.customers} />
        <Stat label="Open returns" value={<Link href="/admin/returns" className="hover:underline">{s.openReturns}</Link>} />
        <Stat label="Open messages" value={<Link href="/admin/messages" className="hover:underline">{s.openMessages ?? 0}</Link>} />
        <Stat label="Seller applications" value={<Link href="/admin/sellers" className="hover:underline">{s.pendingSellers ?? 0}</Link>} hint="waiting for approval" />
      </div>

      <Card title={`Revenue, last ${days === 365 ? '12 months' : `${days} days`}`}>
        {cur.orders === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No orders in this period.{s.lastOrderAt ? ` The latest order was on ${new Date(s.lastOrderAt).toLocaleDateString()}.` : ''}</p>
        ) : (
          <>
            <div className="flex gap-2">
              <div className="flex h-40 flex-col justify-between text-right text-xs text-gray-500" aria-hidden><span>{money(max)}</span><span>{money(max / 2)}</span><span>0</span></div>
              <div className="flex h-40 flex-1 items-end gap-px border-b border-l border-gray-200" role="img" aria-label={`Daily revenue for the last ${days} days`}>
                {o.daily.map((d: any) => (
                  <div key={d.day} title={`${String(d.day).slice(0, 10)}: ${money(d.revenue)} (${d.orders} order${d.orders === 1 ? '' : 's'})`}
                    className={`flex-1 rounded-t ${d.revenue > 0 ? 'bg-primary-500' : 'bg-gray-100'}`} style={{ height: `${d.revenue > 0 ? Math.max(4, (d.revenue / max) * 100) : 2}%` }} />
                ))}
              </div>
            </div>
            <div className="ml-12 mt-1 flex justify-between text-xs text-gray-500"><span>{new Date(o.daily[0].day).toLocaleDateString()}</span><span>{new Date(o.daily[o.daily.length - 1].day).toLocaleDateString()}</span></div>
          </>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Orders by status">
          {statusTotal === 0 ? <p className="text-sm text-gray-500">No orders in this period.</p> : (
            <div className="flex items-center gap-4">
              <div className="h-28 w-28 shrink-0 rounded-full" style={{ background: `conic-gradient(${donut})` }} role="img" aria-label={`${statusTotal} orders by status`}>
                <div className="m-7 flex h-14 w-14 items-center justify-center rounded-full bg-white text-sm font-semibold text-gray-900">{statusTotal}</div>
              </div>
              <ul className="flex-1 space-y-1 text-sm">
                {o.byStatus.map((r: any) => (
                  <li key={r.status} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOURS[r.status] ?? '#6b7280' }} />{r.status}</span>
                    <span className="font-medium">{r.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card title="Best sellers in this period">
          {o.topProducts.length === 0 ? <p className="text-sm text-gray-500">Nothing sold in this period.</p> : (
            <ol className="space-y-3 text-sm">
              {o.topProducts.map((p: any) => (
                <li key={p.productid}>
                  <div className="flex justify-between gap-2"><span className="truncate">{p.title}</span><span className="font-medium">{p.units} sold</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-primary-500" style={{ width: `${(p.units / topMax) * 100}%` }} /></div>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card title="Payment methods">
          {methodTotal === 0 ? <p className="text-sm text-gray-500">No paid orders in this period.</p> : (
            <ul className="space-y-3 text-sm">
              {o.byMethod.map((m: any) => (
                <li key={m.method}>
                  <div className="flex justify-between"><span>{m.method}</span><span className="font-medium">{m.count} ({Math.round((m.count / methodTotal) * 100)}%)</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-primary-500" style={{ width: `${(m.count / methodTotal) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Recent orders" action={<Link href="/admin/orders" className="text-sm text-primary-700 hover:underline">All orders</Link>}>
            {o.recentOrders.length === 0 ? <p className="text-sm text-gray-500">No orders yet.</p> : (
              <ul className="divide-y divide-gray-100">
                {o.recentOrders.map((r: any) => (
                  <li key={r.orderid}>
                    <Link href={`/admin/orders/${r.orderid}`} className="flex items-center gap-3 py-2 hover:bg-gray-50">
                      {r.imglink ? <img src={r.imglink} alt="" className="h-10 w-10 shrink-0 rounded-md border border-gray-200 bg-white object-contain" /> : <span className="h-10 w-10 shrink-0 rounded-md border border-dashed border-gray-300" aria-hidden />}
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="truncate font-medium text-gray-900">{r.title ?? 'Order'}{r.items > 1 ? ` +${r.items - 1} more` : ''}</p>
                        <p className="truncate text-xs text-gray-500">#{r.orderid} &middot; {r.username} &middot; {r.paymentmethod ?? 'No payment'} &middot; {new Date(r.createdat).toLocaleDateString()}</p>
                      </div>
                      <Badge value={r.orderstatus} />
                      <span className="w-20 text-right text-sm font-medium">{money(Number(r.totalamount))}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card title="Low stock">
          {s.lowStock.length === 0 ? <p className="text-sm text-gray-500">Everything is well stocked.</p> : (
            <ul className="space-y-2 text-sm">
              {s.lowStock.slice(0, 8).map((p: any) => (
                <li key={p.productid} className="flex justify-between gap-2"><span className="truncate">{p.title}</span>
                  <span className={p.stock === 0 ? 'font-semibold text-red-600' : 'font-medium text-amber-600'}>{p.stock === 0 ? 'Out' : p.stock}</span></li>
              ))}
            </ul>
          )}
          <Link href="/admin/products" className="mt-3 inline-block text-sm text-primary-700 hover:underline">Manage stock</Link>
        </Card>
      </div>
    </div>
  );
}
