"use client"
import Link from 'next/link';
import { useStaffRole } from '@/components/Admin/useStaffRole';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { adminAddOrderNote, adminDeleteOrderNote, adminFixTracking, adminOrder, adminRefund, adminSetOrderStatus, adminUpdateConsignment } from '@/app/api/admin';
import { Badge, Button, Card, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const NEXT: Record<string, string[]> = {
  Pending: ['Cancelled'], Confirmed: ['Processing', 'Shipped', 'Cancelled'], Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'], Delivered: [], Cancelled: [], Failed: [], Refunded: [],
};

/** One parcel: status, courier, tracking and a printable label. */
function ConsignmentRow({ c, onSaved, setMsg, readOnly }: { c: any; onSaved: () => void; setMsg: (m: { kind: 'error' | 'ok'; text: string } | null) => void; readOnly?: boolean }) {
  const [status, setStatus] = useState(c.status ?? 'pending');
  const [carrier, setCarrier] = useState(c.carrier ?? '');
  const [tracking, setTracking] = useState(c.trackingnumber ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <li className="rounded-md border border-gray-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-medium text-gray-900">{c.seller ?? 'The store'}</span> <Badge value={c.status} />
          <p className="mt-1 text-xs text-gray-500">{(c.items ?? []).map((i: any) => `${i.quantity}× ${i.title}`).join(', ')}</p>
        </div>
        <a href={`/admin/consignments/${c.consignmentid}/label`} className="text-sm font-medium text-primary-700 hover:underline">Shipping label (PDF)</a>
      </div>
      {!readOnly && <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-xs text-gray-600">Status
          <select className={`${inputCls} mt-1 block`} value={status} onChange={e => setStatus(e.target.value)}>
            {['pending', 'ready', 'shipped', 'delivered', 'cancelled'].map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select></label>
        <label className="text-xs text-gray-600">Parcel courier
          <select className={`${inputCls} mt-1 block`} value={carrier} onChange={e => setCarrier(e.target.value)}>
            <option value="">None</option>{['UPS', 'FedEx', 'USPS', 'DHL', 'Royal Mail', 'Other'].map(x => <option key={x} value={x}>{x}</option>)}
          </select></label>
        <label className="min-w-40 flex-1 text-xs text-gray-600">Parcel code
          <input className={`${inputCls} mt-1 block w-full`} value={tracking} onChange={e => setTracking(e.target.value)} /></label>
        <Button disabled={busy} onClick={async () => {
          setBusy(true);
          if (await run(setMsg, () => adminUpdateConsignment(c.consignmentid, { status, carrier: carrier || null, trackingnumber: tracking.trim() || null }), 'Consignment saved')) onSaved();
          setBusy(false);
        }}>Save parcel</Button>
      </div>}
    </li>
  );
}

export default function AdminOrderDetail() {
  const support = useStaffRole() === 'support';
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const [d, setD] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [tracking, setTracking] = useState('');
  const [carrier, setCarrier] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [fix, setFix] = useState<{ tracking: string; carrier: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminOrder(orderId);
    if (r.status === 200) setD(r.data); else setLoadError(r.status === 404 ? 'Order not found' : r.error ?? 'Could not load order');
  }, [orderId]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<any>, okText: string) => {
    setBusy(true);
    const ok = await run(setMsg, fn, okText);
    if (ok) await load();
    setBusy(false);
    return ok;
  };

  if (loadError) return <div className="space-y-3"><Notice kind="error">{loadError}</Notice><Link className="text-sm text-primary-700" href="/admin/orders">&larr; Orders</Link></div>;
  if (!d) return <p className="text-sm text-gray-500">Loading&hellip;</p>;

  const o = d.order;

  // Orders placed before the subtotal was stored have none; the items add up to it.
  const itemsTotal = Math.round(d.items.reduce((n: number, i: any) => n + Number(i.unit_price) * i.quantity, 0) * 100) / 100;
  const subtotal = o.subtotal != null ? Number(o.subtotal) : itemsTotal;
  // Not stored on its own: it is what is left of the total after the other lines, and only exists for cash on delivery.
  const codFee = o.paymentmethod === 'Payment on Delivery'
    ? Math.max(0, Math.round((Number(o.totalamount) - (subtotal - Number(o.discount_amount ?? 0) + Number(o.shippingcost ?? 0) + Number(o.tax_amount ?? 0))) * 100) / 100)
    : 0;
  // What can go back to the customer is what they actually paid, not the order total (they differ on old or edited orders).
  const paid = o.paid_amount != null ? Number(o.paid_amount) : Number(o.totalamount);
  const refundable = Math.max(0, Math.round((paid - Number(o.refunded_amount)) * 100) / 100);
  const paidMismatch = o.paid_amount != null && o.paymentstatus !== 'Pending' && Number(o.gift_card_amount ?? 0) === 0 && Math.abs(paid - Number(o.totalamount)) > 0.009;
  const canRefund = !support && ['Confirmed', 'Partially Refunded'].includes(o.paymentstatus) && !['Cancelled', 'Failed', 'Refunded'].includes(o.orderstatus) && refundable > 0;

  return (
    <div className="space-y-4">
      <Link className="text-sm text-primary-700 hover:underline" href="/admin/orders">&larr; Orders</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Order #{o.orderid}</h1><Badge value={o.orderstatus} /><Badge value={o.paymentstatus} label={`Payment: ${o.paymentstatus === 'Confirmed' ? 'paid' : String(o.paymentstatus).toLowerCase()}`} />
        <a href={`/invoice/${o.orderid}`} className="text-sm text-primary-700 hover:underline">Invoice (PDF)</a>
        <a href={`/admin/orders/${o.orderid}/invoice/pos`} className="text-sm text-primary-700 hover:underline">POS receipt</a>
        <a href={`/admin/orders/${o.orderid}/invoice/sticker`} className="text-sm text-primary-700 hover:underline">Sticker</a>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {paidMismatch && <Notice kind="error">The payment recorded for this order is {money(paid)}, but the order total is {money(o.totalamount)}. Refunds are limited to what was actually paid. Check the payment before refunding.</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {(d.shipments ?? []).length > 1 && (
            <Card title="Parcels">
              <p className="mb-2 text-xs text-gray-500">This order ships in {d.shipments.length} parcels. Each seller sends and tracks their own.</p>
              <ul className="space-y-2 text-sm">
                {d.shipments.map((sh: any, i: number) => (
                  <li key={i} className="rounded-md border border-gray-200 p-2">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-gray-900">{sh.seller_id ? <a className="text-primary-700 hover:underline" href={`/admin/sellers/${sh.seller_id}`}>{sh.sender}</a> : sh.sender}</span><Badge value={sh.status} />
                      {sh.trackingnumber && <span className="text-xs text-gray-500">{sh.carrier ? `${sh.carrier} ` : ''}{sh.trackingnumber}</span>}</div>
                    <p className="mt-1 text-gray-600">{sh.items.join(', ')}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(d.consignments ?? []).length > 0 && (
            <Card title="Consignments">
              <p className="mb-3 text-xs text-gray-500">One parcel per seller. Update the courier and tracking, then print the label.</p>
              <ul className="space-y-2">{d.consignments.map((c: any) => <ConsignmentRow key={c.consignmentid} c={c} onSaved={load} setMsg={setMsg} readOnly={support} />)}</ul>
            </Card>
          )}
          <Card title="Items">
            <div className="overflow-x-auto"><table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
              {d.items.map((i: any) => (
                <tr key={i.productid}><td className="py-2">{i.title}</td><td className="text-gray-500">&times; {i.quantity}</td><td className="text-right">{money(Number(i.unit_price) * i.quantity)}</td></tr>
              ))}
            </tbody></table></div>
            <dl className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm">
              {[['Subtotal', subtotal], ['Discount', o.discount_amount ? -o.discount_amount : 0], ['Shipping', o.shippingcost],
                ...(codFee > 0 ? [['Cash on delivery fee', codFee]] : []), ['Tax', o.tax_amount]].map(([k, v]) => (
                <div key={k as string} className="flex justify-between text-gray-600"><dt>{k}{k === 'Discount' && o.coupon_code ? ` (${o.coupon_code})` : ''}</dt><dd>{money(Number(v ?? 0))}</dd></div>
              ))}
              <div className="flex justify-between font-semibold text-gray-900"><dt>Total</dt><dd>{money(o.totalamount)}</dd></div>
              {Number(o.gift_card_amount) > 0 && <div className="flex justify-between text-gray-600"><dt>Paid by gift card</dt><dd>{money(Number(o.gift_card_amount))}</dd></div>}
              {Number(o.refunded_amount) > 0 && <div className="flex justify-between text-purple-700"><dt>Refunded</dt><dd>{money(o.refunded_amount)}</dd></div>}
            </dl>
          </Card>

          {d.delivery && (
            <Card title="Delivery rider">
              <p className="text-sm text-gray-900"><span className="font-medium">{d.delivery.rider}</span>{d.delivery.vehicle ? ` · ${d.delivery.vehicle}` : ''}{d.delivery.phone ? ` · ${d.delivery.phone}` : ''}</p>
              <p className="mt-1 text-sm text-gray-600 capitalize">{String(d.delivery.status).replace('_', ' ')}{d.delivery.delivered_at ? ` on ${when(d.delivery.delivered_at)}` : ''}</p>
              {Number(d.delivery.cash_due) > 0 && <p className="mt-1 text-sm text-gray-600">Cash due {money(Number(d.delivery.cash_due))}, collected {money(Number(d.delivery.cash_collected))}</p>}
              {d.delivery.note && <p className="mt-1 text-sm text-gray-500">{d.delivery.note}</p>}
              <a href="/admin/dispatch" className="mt-2 inline-block text-sm text-primary-700 hover:underline">Open dispatch board</a>
            </Card>
          )}

          <Card title="History">
            <ol className="space-y-2 text-sm">
              {d.history.map((h: any, i: number) => (
                <li key={i} className={`flex flex-wrap items-center gap-2 ${h.internal ? 'rounded bg-amber-50 px-2 py-1' : ''}`}><Badge value={h.status} /><span className="text-gray-500">{when(h.createdat)}</span>{h.internal && <span className="text-xs font-medium text-amber-800">Internal note</span>}{h.note && <span className="text-gray-700">&mdash; {h.note}</span>}
                  {!support && h.internal && h.note && <button type="button" className="text-xs font-medium text-red-600 hover:underline" onClick={() => { if (confirm('Delete this note?')) act(() => adminDeleteOrderNote(orderId, h.historyid), 'Note deleted'); }}>Delete</button>}</li>
              ))}
            </ol>
          </Card>
          <Card title="Internal notes">
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); act(async () => { const r = await adminAddOrderNote(orderId, note); if (r.status === 201) setNote(''); return r; }, 'Note added'); }}>
              <input required maxLength={1000} aria-label="Internal note" className={`${inputCls} min-w-0 flex-1`} placeholder="Only admins can see this" value={note} onChange={e => setNote(e.target.value)} />
              <Button disabled={busy}>Add note</Button>
            </form>
            <p className="mt-2 text-xs text-gray-500">Shown in the history above, highlighted. Customers and sellers never see these.</p>
          </Card>
          {d.returns.length > 0 && (
            <Card title="Returns" action={<Link href="/admin/returns" className="text-sm text-primary-700 hover:underline">Manage</Link>}>
              <ul className="space-y-2 text-sm">{d.returns.map((r: any) => <li key={r.returnid}><Badge value={r.status} /> <span className="text-gray-700">{r.reason}</span></li>)}</ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Customer">
            <div className="text-sm"><div className="font-medium">{o.username}</div><div className="text-gray-600">{o.email}</div><div className="text-gray-600">{o.mobile_number}</div>
              <address className="mt-2 not-italic text-gray-600">{o.addressline1}{o.addressline2 ? `, ${o.addressline2}` : ''}<br />{o.city}, {o.state} {o.postalcode}<br />{o.country}</address></div>
          </Card>

          <Card title="Fulfilment">
            <div className="space-y-3 text-sm">
              {o.trackingnumber && !fix && <div>Tracking{o.carrier ? ` (${o.carrier})` : ''}: <span className="font-mono">{o.trackingnumber}</span>
                {['Processing', 'Shipped', 'Delivered'].includes(o.orderstatus) && <button type="button" className="ml-2 text-xs font-medium text-primary-700 hover:underline" onClick={() => setFix({ tracking: o.trackingnumber, carrier: o.carrier ?? '' })}>Edit</button>}</div>}
              {fix && (
                <form className="space-y-2" onSubmit={async e => { e.preventDefault(); const ok = await act(() => adminFixTracking(orderId, fix.tracking, fix.carrier || undefined), 'Tracking updated'); if (ok) setFix(null); }}>
                  <select aria-label="Carrier" className={`${inputCls} w-full`} value={fix.carrier} onChange={e => setFix({ ...fix, carrier: e.target.value })}><option value="">Carrier (optional)</option>{['UPS', 'FedEx', 'USPS', 'DHL', 'Royal Mail', 'Other'].map(c => <option key={c} value={c}>{c}</option>)}</select>
                  <input required minLength={3} maxLength={100} aria-label="Tracking number" className={`${inputCls} w-full`} value={fix.tracking} onChange={e => setFix({ ...fix, tracking: e.target.value })} />
                  <div className="flex gap-2"><Button disabled={busy}>Save tracking</Button><Button type="button" variant="ghost" onClick={() => setFix(null)}>Cancel</Button></div>
                </form>
              )}
              {NEXT[o.orderstatus]?.length ? (
                <>
                  {NEXT[o.orderstatus].some(s => s === 'Shipped') && (<>
                    <select aria-label="Carrier" className={`${inputCls} w-full`} value={carrier} onChange={e => setCarrier(e.target.value)}>
                      <option value="">Carrier (optional)</option>
                      {['UPS', 'FedEx', 'USPS', 'DHL', 'Royal Mail', 'Other'].map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input aria-label="Tracking number" className={`${inputCls} w-full`} placeholder="Tracking number (optional)" value={tracking} onChange={e => setTracking(e.target.value)} />
                  </>)}
                  <div className="flex flex-wrap gap-2">
                    {NEXT[o.orderstatus].map(s => (
                      <Button key={s} variant={s === 'Cancelled' ? 'dangerGhost' : 'primary'} disabled={busy}
                        onClick={() => {
                          if (s === 'Cancelled' && !confirm('Cancel this order? Stock is restored and any card payment is refunded.')) return;
                          act(() => adminSetOrderStatus(orderId, s, s === 'Shipped' ? { ...(tracking ? { trackingnumber: tracking } : {}), ...(carrier ? { carrier } : {}) } : {}), `Order marked ${s}`);
                        }}>
                        {s === 'Cancelled' ? 'Cancel order' : `Mark ${s.toLowerCase()}`}
                      </Button>
                    ))}
                  </div>
                </>
              ) : <p className="text-gray-500">No further actions: this order is {o.orderstatus.toLowerCase()}.</p>}
            </div>
          </Card>

          {canRefund && (
            <Card title="Refund">
              <div className="space-y-2 text-sm">
                <p className="text-gray-600">Up to {money(refundable)} can be refunded{o.paymentmethod === 'Card' ? ' to the customer’s card' : ' (cash on delivery, recorded only)'}.</p>
                <input aria-label="Refund amount" type="number" step="0.01" min="0.01" max={refundable} className={`${inputCls} w-full`} placeholder={`Amount (blank = full ${money(refundable)})`} value={refundAmount} onChange={e => setRefundAmount(e.target.value)} />
                <Button variant="dangerGhost" disabled={busy} onClick={() => {
                  if (refundAmount) {
                    const n = Number(refundAmount);
                    if (!Number.isFinite(n) || n <= 0 || n > refundable) { setMsg({ kind: 'error', text: `Enter a refund between 0.01 and ${money(refundable)}.` }); return; }
                  }
                  const amt = refundAmount ? Number(refundAmount) : undefined;
                  if (!confirm(`Refund ${money(amt ?? refundable)}? This cannot be undone.`)) return;
                  act(async () => { const r = await adminRefund(orderId, amt); if (r.status === 200) setRefundAmount(''); return r; }, 'Refund issued');
                }}>Issue refund</Button>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
