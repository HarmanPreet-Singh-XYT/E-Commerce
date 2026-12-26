import React, { useCallback, useEffect, useState } from 'react'
import { cancelOrderHandler, orderTimelineHandler, requestReturnHandler } from '@/app/api/orders'
import Shipments, { ContactSellers, type Shipment } from './Shipments'

interface Step { status: string; note: string | null; createdat: string }
interface Timeline { status: string; shipments?: Shipment[]; shipping?: { carrier: string | null; trackingnumber: string; trackingurl: string | null } | null; history: Step[]; return: { status: string; reason: string; admin_note: string | null } | null }

const CANCELLABLE = ['Pending', 'Confirmed', 'Processing'];

/** Order timeline plus the cancel / return actions that are valid for the order's current state. */
const OrderActions = ({ orderId, onChanged }: { orderId: number | string; onChanged?: () => void }) => {
  const [t, setT] = useState<Timeline | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await orderTimelineHandler(orderId);
    if (r.status === 200) { setT(r.data); setLoadError(null); }
    else setLoadError(r.status === 401 ? 'Please sign in to see your order progress.' : 'Could not load the order progress right now.');
  }, [orderId]);
  useEffect(() => { load(); }, [load]);

  if (!t) return loadError ? (
    <div className="mt-8 rounded-xl border px-6 py-5 text-sm">
      <p role="alert" className="text-gray-700">{loadError}</p>
      <button type="button" onClick={load} className="mt-2 text-primary-700 underline">Try again</button>
    </div>
  ) : null;

  const cancel = async () => {
    if (!confirm('Cancel this order? Any card payment will be refunded.')) return;
    setBusy(true); setMsg(null);
    const r = await cancelOrderHandler(orderId);
    if (r.status === 200) { setMsg({ kind: 'ok', text: 'Your order was cancelled.' }); await load(); onChanged?.(); }
    else setMsg({ kind: 'error', text: r.data?.error ?? 'Could not cancel this order.' });
    setBusy(false);
  };
  const sendReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await requestReturnHandler(orderId, reason);
    if (r.status === 201) { setMsg({ kind: 'ok', text: 'Return requested. We will email you once it is reviewed.' }); setReturning(false); setReason(''); await load(); }
    else setMsg({ kind: 'error', text: r.data?.error ?? 'Could not request a return.' });
    setBusy(false);
  };

  const canReturn = t.status === 'Delivered' && (!t.return || t.return.status === 'Rejected');
  return (
    <div className="mt-8 border rounded-xl px-6 py-6">
      <h3 className="font-semibold text-xl mb-4">Order Progress</h3>
      <ol className="space-y-3">
        {t.history.map((h, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 text-sm">
            <span className="font-medium">{h.status}</span>
            <span className="text-silver">{new Date(h.createdat).toLocaleString()}</span>
          </li>
        ))}
      </ol>
      <Shipments shipments={t.shipments} />
      <ContactSellers orderId={Number(orderId)} shipments={t.shipments} />
      {t.shipping && !(t.shipments && t.shipments.length > 1) && (
        <p className="mt-4 text-sm">{t.shipping.carrier ?? 'Tracking'} number: <span className="font-mono font-medium">{t.shipping.trackingnumber}</span>
          {t.shipping.trackingurl && <> &middot; <a href={t.shipping.trackingurl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 hover:underline">Track with {t.shipping.carrier}</a></>}</p>
      )}
      {t.return && (
        <p className="mt-4 text-sm">Return status: <span className="font-semibold">{t.return.status}</span>
          {t.return.admin_note ? <span className="text-silver"> &mdash; {t.return.admin_note}</span> : null}</p>
      )}
      {msg && <p role={msg.kind === 'error' ? 'alert' : 'status'} className={`mt-4 text-sm ${msg.kind === 'error' ? 'text-red-600' : 'text-green-600'}`}>{msg.text}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {!['Pending', 'Failed'].includes(t.status) && (
          <a href={`/invoice/${orderId}`} className="btn-outline">Download invoice</a>
        )}
        {CANCELLABLE.includes(t.status) && (
          <button disabled={busy} onClick={cancel} className="border-[1.5px] border-red-500 text-red-600 hover:bg-red-600 hover:text-white transition-colors duration-300 py-2 px-6 rounded-xl disabled:opacity-50">Cancel order</button>
        )}
        {canReturn && !returning && (
          <button onClick={() => setReturning(true)} className="btn-outline">Return items</button>
        )}
      </div>
      {returning && (
        <form onSubmit={sendReturn} className="mt-4 flex flex-col gap-3 max-w-xl">
          <label htmlFor="return-reason" className="text-sm font-medium">Why are you returning this order?</label>
          <textarea id="return-reason" required minLength={5} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} rows={3} className="border rounded-lg p-3 text-sm" />
          <div className="flex gap-3">
            <button disabled={busy || reason.trim().length < 5} className="bg-black text-white py-2 px-6 rounded-xl disabled:opacity-50">Submit return request</button>
            <button type="button" onClick={() => setReturning(false)} className="py-2 px-6 rounded-xl border-[1.5px]">Never mind</button>
          </div>
        </form>
      )}
    </div>
  );
};

export default OrderActions;
