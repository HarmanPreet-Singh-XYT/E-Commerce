"use client"
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { sellerCancelItems, sellerDeliver, sellerFixTracking, sellerOrder, sellerShip } from '@/app/api/seller';
import { Badge, Button, Card, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

export default function SellerOrder() {
  const { id } = useParams<{ id: string }>();
  const oid = Number(id);
  const [d, setD] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [tracking, setTracking] = useState(''); const [carrier, setCarrier] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [fix, setFix] = useState<{ tracking: string; carrier: string } | null>(null);
  const load = useCallback(async () => {
    const r = await sellerOrder(oid);
    if (r.status === 200) setD(r.data); else setLoadError(r.status === 404 ? 'Order not found' : r.error ?? 'Could not load this order');
  }, [oid]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn: () => Promise<any>, ok: string, after?: () => void) => { setBusy(true); if (await run(setMsg, fn, ok)) { setTracking(''); after?.(); await load(); } setBusy(false); };

  if (loadError) return <div className="space-y-3"><Notice kind="error">{loadError}</Notice><Link className="text-sm text-primary-700" href="/seller/orders">&larr; Orders</Link></div>;
  if (!d) return <p className="text-sm text-gray-500">Loading&hellip;</p>;
  const o = d.order;
  return (
    <div className="max-w-4xl space-y-4">
      <Link className="text-sm text-primary-700 hover:underline" href="/seller/orders">&larr; Orders</Link>
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold text-gray-900">Order #{o.orderid}</h1><Badge value={o.orderstatus} /><span className="text-sm text-gray-500">placed {when(o.createdat)}</span></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Your items">
        <ul className="divide-y divide-gray-100 text-sm">{d.items.map((i: any) => (
          <li key={i.orderitemid} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div><div className="font-medium">{i.title} &times; {i.quantity}</div><div className="text-gray-500">{[i.colorname, i.sizename].filter(Boolean).join(' / ')}</div>
              {i.tracking_number && <div className="text-xs text-gray-500">Tracking {i.tracking_number}{i.carrier ? ` (${i.carrier})` : ''}</div>}</div>
            <div className="text-right"><Badge value={i.fulfilment_status === 'Pending' ? 'Pending' : i.fulfilment_status} /> <span className="text-xs text-gray-500">{i.fulfilment_status}</span>
              <div className="mt-1 text-xs text-gray-500">{money(Number(i.unit_price) * i.quantity)} · you earn {money(i.seller_earning)} ({Number(i.commission_percent)}% commission)</div></div>
          </li>
        ))}</ul>
      </Card>
      <Card title="Deliver to">
        <div className="text-sm"><div className="font-medium">{o.ship_name}</div><div>{o.addressline1}{o.addressline2 ? `, ${o.addressline2}` : ''}</div><div>{o.city}, {o.state} {o.postalcode}</div><div>{o.country}</div><div className="mt-1 text-gray-500">{o.ship_phone}</div>
          <div className="mt-2 text-gray-600">Payment: {o.paymentmethod}{o.paymentmethod === 'Payment on Delivery' ? ' (collect on delivery)' : ''} · {o.paymentstatus}</div></div>
      </Card>
      {d.canShip && (
        <Card title="Mark as shipped">
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act(() => sellerShip(oid, tracking, carrier || undefined), 'Marked as shipped'); }}>
            <label className="text-sm text-gray-700">Tracking number<input required minLength={3} maxLength={100} className={`${inputCls} mt-1 block w-56`} value={tracking} onChange={e => setTracking(e.target.value)} /></label>
            <label className="text-sm text-gray-700">Carrier (optional)<input maxLength={30} className={`${inputCls} mt-1 block w-40`} value={carrier} onChange={e => setCarrier(e.target.value)} placeholder="DHL, UPS…" /></label>
            <Button disabled={busy}>Mark shipped</Button>
          </form>
          <p className="mt-2 text-xs text-gray-500">The customer is emailed when every seller in the order has shipped.</p>
        </Card>
      )}
      {['Confirmed', 'Processing'].includes(o.orderstatus) && d.items.some((i: any) => i.fulfilment_status === 'Pending') && (
        <Card title="Can’t supply some items?">
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); if (confirm('Cancel your unshipped items in this order? The customer is refunded for them and your stock is put back.')) act(() => sellerCancelItems(oid, cancelReason), 'Your unshipped items were cancelled and the customer refunded', () => setCancelReason('')); }}>
            <label className="text-sm text-gray-700">Reason for the customer<input required minLength={3} maxLength={200} className={`${inputCls} mt-1 block w-72`} value={cancelReason} onChange={e => setCancelReason(e.target.value)} placeholder="Out of stock" /></label>
            <Button type="submit" variant="danger" disabled={busy}>Cancel my unshipped items</Button>
          </form>
          <p className="mt-2 text-xs text-gray-500">Only your unshipped items are cancelled. The customer is emailed and refunded their share. If these are the only items in the order, the whole order is cancelled.</p>
        </Card>
      )}
      {d.items.some((i: any) => i.fulfilment_status === 'Shipped') && (
        <Card title="Tracking">
          {!fix ? (
            <div className="flex flex-wrap items-center gap-3 text-sm"><span>{d.items.find((i: any) => i.fulfilment_status === 'Shipped')?.tracking_number}</span>
              <Button variant="ghost" onClick={() => { const i = d.items.find((x: any) => x.fulfilment_status === 'Shipped'); setFix({ tracking: i.tracking_number ?? '', carrier: i.carrier ?? '' }); }}>Correct tracking</Button></div>
          ) : (
            <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act(() => sellerFixTracking(oid, fix.tracking, fix.carrier || undefined), 'Tracking corrected', () => setFix(null)); }}>
              <label className="text-sm text-gray-700">Tracking number<input required minLength={3} maxLength={100} className={`${inputCls} mt-1 block w-56`} value={fix.tracking} onChange={e => setFix({ ...fix, tracking: e.target.value })} /></label>
              <label className="text-sm text-gray-700">Carrier<input maxLength={30} className={`${inputCls} mt-1 block w-40`} value={fix.carrier} onChange={e => setFix({ ...fix, carrier: e.target.value })} /></label>
              <Button disabled={busy}>Save</Button><Button type="button" variant="ghost" onClick={() => setFix(null)}>Cancel</Button>
            </form>
          )}
        </Card>
      )}
      {d.canDeliver && <Card title="Delivery"><Button disabled={busy} onClick={() => act(() => sellerDeliver(oid), 'Marked as delivered')}>Mark my items delivered</Button></Card>}
      {!d.canShip && !d.canDeliver && d.items.some((i: any) => i.fulfilment_status === 'Pending') && <Notice kind="error">{o.orderstatus === 'Cancelled' || o.orderstatus === 'Failed' ? 'This order was cancelled.' : o.paymentmethod === 'Card' && o.paymentstatus !== 'Confirmed' ? 'Waiting for the card payment to clear before you ship.' : `This order is ${o.orderstatus}.`}</Notice>}
      {d.return && <Card title={`Return #${d.return.returnid}: ${d.return.status}`}><p className="text-sm text-gray-700">{d.return.reason}</p><Link className="mt-2 inline-block text-sm text-primary-700 hover:underline" href="/seller/returns">Handle returns</Link></Card>}
    </div>
  );
}
