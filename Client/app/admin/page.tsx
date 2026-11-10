import { adminStats } from '@/app/api/admin';
import { Badge, Card, Stat } from '@/components/Admin/ui';
import { baseMoney as money } from '@/components/Admin/format';
import Link from 'next/link';

export default async function Dashboard() {
  const res = await adminStats();
  if (res.status !== 200) return <p className="text-sm text-red-600">Could not load stats ({res.error ?? res.status}).</p>;
  const s = res.data;
  const max = Math.max(1, ...s.last30Days.map((d: any) => d.revenue));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-gray-900">Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-7">
        <Stat label="Net revenue" value={money(s.revenue.net)} hint={`${money(s.revenue.gross)} gross, ${money(s.revenue.refunded)} refunded`} />
        <Stat label="Orders" value={s.revenue.orders} />
        <Stat label="Customers" value={s.customers} />
        <Stat label="Open returns" value={<Link href="/admin/returns" className="hover:underline">{s.openReturns}</Link>} />
        <Stat label="Seller applications" value={<Link href="/admin/sellers" className="hover:underline">{s.pendingSellers ?? 0}</Link>} hint="waiting for approval" />
        <Stat label="Open messages" value={<Link href="/admin/messages" className="hover:underline">{s.openMessages ?? 0}</Link>} />
        <Stat label="Low stock" value={<Link href="/admin/products" className="hover:underline">{s.lowStock.length}</Link>} hint={`at or below ${s.lowStockThreshold}`} />
      </div>

      <Card title="Revenue, last 30 days">
        {s.last30Days.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">No orders in this period.</p> : (
          <div className="flex h-32 items-end gap-1" role="img" aria-label="Daily revenue bar chart">
            {s.last30Days.map((d: any) => (
              <div key={d.day} title={`${d.day}: ${money(d.revenue)} (${d.orders} orders)`} className="flex-1 rounded-t bg-primary-500" style={{ height: `${Math.max(4, (d.revenue / max) * 100)}%` }} />
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Orders by status">
          <ul className="space-y-2 text-sm">
            {s.ordersByStatus.map((r: any) => (
              <li key={r.status} className="flex items-center justify-between"><Badge value={r.status} /><span className="font-medium">{r.count}</span></li>
            ))}
          </ul>
        </Card>
        <Card title="Low stock">
          {s.lowStock.length === 0 ? <p className="text-sm text-gray-500">Everything is well stocked.</p> : (
            <ul className="space-y-2 text-sm">
              {s.lowStock.slice(0, 8).map((p: any) => (
                <li key={p.productid} className="flex justify-between gap-2"><span className="truncate">{p.title}</span>
                  <span className={p.stock === 0 ? 'font-semibold text-red-600' : 'font-medium text-amber-600'}>{p.stock === 0 ? 'Out' : p.stock}</span></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Top sellers">
          <ol className="space-y-2 text-sm">
            {s.topProducts.map((p: any) => (
              <li key={p.productid} className="flex justify-between gap-2"><span className="truncate">{p.title}</span><span className="font-medium">{p.sold ?? 0} sold</span></li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
