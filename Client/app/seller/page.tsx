import Link from 'next/link';
import { sellerStats } from '@/app/api/seller';
import { Card, Stat } from '@/components/Admin/ui';
import { baseMoney as money } from '@/components/Admin/format';

export const dynamic = 'force-dynamic';

export default async function SellerDashboard() {
  const res = await sellerStats();
  if (res.status !== 200) return <p className="text-sm text-red-600">Could not load your dashboard ({res.error ?? res.status}).</p>;
  const s = res.data;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-gray-900">Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="To ship" value={<Link href="/seller/orders?status=To%20ship" className="hover:underline">{s.toShip}</Link>} hint="orders waiting for you" />
        <Stat label="Sales, 30 days" value={money(s.last30.gross)} hint={`${s.last30.orders} orders · ${s.last30.units} items`} />
        <Stat label="Your earnings, 30 days" value={money(s.last30.earned)} hint="after the store’s commission" />
        <Stat label="Open returns" value={<Link href="/seller/returns" className="hover:underline">{s.openReturns}</Link>} />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Available to pay out" value={money(s.balance.available)} hint="delivered and past the return window" />
        <Stat label="Pending" value={money(s.balance.pending)} hint="not delivered yet, or still in the return window" />
        <Stat label="Paid out so far" value={money(s.balance.paidOut)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Best sellers">
          {s.topProducts.length === 0 ? <p className="text-sm text-gray-500">No sales yet.</p> : (
            <ol className="space-y-2 text-sm">{s.topProducts.map((p: any) => <li key={p.productid} className="flex justify-between gap-2"><Link className="truncate text-primary-700 hover:underline" href={`/seller/products/${p.productid}`}>{p.title}</Link><span className="font-medium">{p.units} sold</span></li>)}</ol>
          )}
        </Card>
        <Card title="Low stock">
          {s.lowStock.length === 0 ? <p className="text-sm text-gray-500">Everything is well stocked.</p> : (
            <ul className="space-y-2 text-sm">{s.lowStock.map((p: any) => <li key={p.productid} className="flex justify-between gap-2"><Link className="truncate text-primary-700 hover:underline" href={`/seller/products/${p.productid}`}>{p.title}</Link><span className={p.stock === 0 ? 'font-semibold text-red-600' : 'font-medium text-amber-600'}>{p.stock === 0 ? 'Out' : p.stock}</span></li>)}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}
