import type { Metadata } from 'next';
import Link from 'next/link';
import backendClient from '@/Helpers/backendClient';
import { moneyAt } from '@/components/Admin/format';
import GuestOrderActions from './GuestOrderActions';
import Shipments from '@/components/Orders/Shipments';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Track your order', robots: { index: false, follow: false } };


export default async function Track({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let data: any = null;
  try { data = (await backendClient.get(`/api/track/${encodeURIComponent(token)}`)).data; } catch { /* not found */ }

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
          <h1 className="text-xl font-semibold text-gray-900">We couldn&rsquo;t find that order</h1>
          <p className="mt-2 text-sm text-gray-600">The link may be incomplete or expired. Use the link in your confirmation email, or find it with your order number.</p>
          <Link href="/track" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700">Find my order</Link>
        </div>
      </main>
    );
  }
  const { order: o, items, history } = data;
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6 rounded-xl bg-white p-8 shadow">
        <div>
          <p className="text-sm text-gray-500">Order #{o.orderid}</p>
          <h1 className="text-2xl font-semibold text-gray-900">{o.orderstatus}</h1>
          <p className="mt-1 text-sm text-gray-600">Placed {new Date(o.createdat).toLocaleDateString()} &middot; shipping to {o.city}, {o.country}</p>
          {o.trackingnumber && o.orderstatus !== 'Confirmed' && <p className="mt-1 text-sm">{o.carrier ?? 'Tracking'} number: <span className="font-mono font-medium">{o.trackingnumber}</span>{o.trackingurl && <> &middot; <a href={o.trackingurl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 hover:underline">Track with {o.carrier}</a></>}</p>}
          {o.estimated_delivery && !['Delivered', 'Cancelled', 'Failed', 'Refunded'].includes(o.orderstatus) && <p className="mt-1 text-sm text-gray-600">Estimated delivery: {new Date(o.estimated_delivery).toLocaleDateString()}</p>}
        </div>
        <Shipments shipments={data.shipments} />
        <ol className="space-y-2 border-l-2 border-gray-200 pl-4 text-sm">
          {history.map((h: any, i: number) => <li key={i}><span className="font-medium">{h.status}</span> <span className="text-gray-500">{new Date(h.createdat).toLocaleString()}</span></li>)}
        </ol>
        <table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
          {items.map((it: any, i: number) => <tr key={i}><td className="py-2">{it.title} <span className="text-gray-500">&times; {it.quantity}</span></td><td className="text-right">{moneyAt(Number(it.unit_price) * it.quantity, o.currency, o.fx_rate)}</td></tr>)}
        </tbody></table>
        <div className="flex justify-between border-t pt-3 text-base font-semibold"><span>Total ({o.paymentmethod})</span><span>{moneyAt(o.totalamount, o.currency, o.fx_rate)}</span></div>
        <GuestOrderActions token={token} status={o.orderstatus} />
        <p className="text-xs text-gray-500">Questions? Reply to your confirmation email and quote the order number.</p>
      </div>
    </main>
  );
}
