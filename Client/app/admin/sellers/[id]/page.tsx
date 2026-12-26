"use client"
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { adminEditSeller, adminRecordClawback, adminRecordPayout, adminSeller, adminSellerCapabilities, adminSetSellerCapability, adminSetSellerCommission, adminSetSellerStatus } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, money, run, when } from '@/components/Admin/ui';

export default function AdminSeller() {
  const { id } = useParams<{ id: string }>();
  const sid = Number(id);
  const [d, setD] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [rate, setRate] = useState('');
  const [pay, setPay] = useState({ amount: '', method: 'Bank transfer', reference: '', note: '', viaStripe: false });
  const [caps, setCaps] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [r, c] = await Promise.all([adminSeller(sid), adminSellerCapabilities(sid)]);
    if (r.status !== 200) { setLoadError(r.status === 404 ? 'Seller not found' : r.error ?? 'Could not load this seller'); return; }
    setD(r.data);
    setRate(r.data.seller.commission_percent === null ? '' : String(Number(r.data.seller.commission_percent)));
    if (c.status === 200) setCaps(c.data.capabilities);
  }, [sid]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn: () => Promise<any>, ok: string, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    const okDone = await run(setMsg, fn, ok);
    if (okDone) { after?.(); await load(); }
    setBusy(false);
    return okDone;
  };

  if (loadError) return <div className="space-y-3"><Notice kind="error">{loadError}</Notice><Link className="text-sm text-primary-700" href="/admin/sellers">&larr; Sellers</Link></div>;
  if (!d) return <p className="text-sm text-gray-500">Loading&hellip;</p>;
  const s = d.seller;
  const status = (to: 'approved' | 'rejected' | 'suspended', label: string, variant: 'primary' | 'danger' | 'ghost' = 'primary') =>
    <Button variant={variant} onClick={() => { const takesOffSale = to !== 'approved'; if (!takesOffSale || confirm(`${label} ${s.company_name}? ${takesOffSale ? 'Their listings come off sale.' : ''}`)) act(() => adminSetSellerStatus(sid, to, note || undefined), `${s.company_name}: ${to}`, () => setNote('')); }}>{label}</Button>;
  return (
    <div className="max-w-4xl space-y-4">
      <Link className="text-sm text-primary-700 hover:underline" href="/admin/sellers">&larr; Sellers</Link>
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold text-gray-900">{s.company_name}</h1>{s.has_account && <><Badge value={({ pending: 'Pending', approved: 'Confirmed', suspended: 'Cancelled', rejected: 'Failed', closed: 'Cancelled' } as any)[s.status]} /><span className="text-sm capitalize text-gray-500">{s.status}</span></>}</div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Business" action={!edit && <Button variant="ghost" onClick={() => setEdit({ company_name: s.company_name ?? '', name: s.name ?? '', email: s.email ?? '', phone_number: s.phone_number ?? '', store_url: s.store_url ?? '', business_description: s.business_description ?? '', payout_details: s.payout_details ?? '' })}>Edit</Button>}>
        {edit && (
          <form className="mb-4 grid gap-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); act(() => adminEditSeller(sid, edit), 'Seller details saved', () => setEdit(null)); }}>
            {([['company_name', 'Company name', true], ['name', 'Contact name'], ['email', 'Email'], ['phone_number', 'Phone'], ['store_url', 'Website']] as [string, string, boolean?][]).map(([k, label, req]) => (
              <label key={k} className="text-sm text-gray-700">{label}<input required={!!req} type={k === 'email' ? 'email' : k === 'store_url' ? 'url' : 'text'} className={`${inputCls} mt-1 w-full`} value={edit[k]} onChange={e => setEdit({ ...edit, [k]: e.target.value })} /></label>
            ))}
            <label className="text-sm text-gray-700 sm:col-span-2">About<textarea rows={3} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={edit.business_description} onChange={e => setEdit({ ...edit, business_description: e.target.value })} /></label>
            <label className="text-sm text-gray-700 sm:col-span-2">Payout details<textarea rows={2} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={edit.payout_details} onChange={e => setEdit({ ...edit, payout_details: e.target.value })} /></label>
            <div className="flex gap-2 sm:col-span-2"><Button>Save</Button><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
          </form>
        )}
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-gray-500">Contact</dt><dd>{[s.name, s.email, s.phone_number].filter(Boolean).join(' · ') || '—'}</dd></div>
          <div><dt className="text-gray-500">Website</dt><dd>{s.store_url ? <a className="text-primary-700 hover:underline" href={s.store_url} target="_blank" rel="noopener noreferrer nofollow">{s.store_url}</a> : '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-gray-500">About</dt><dd className="whitespace-pre-line">{s.business_description || '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-gray-500">Payout details</dt><dd className="whitespace-pre-line">{s.payout_details || <span className="text-amber-700">None given yet</span>}</dd></div>
          {s.applied_at && <div><dt className="text-gray-500">Applied</dt><dd>{when(s.applied_at)}</dd></div>}
          {s.decided_at && <div><dt className="text-gray-500">Last decision</dt><dd>{when(s.decided_at)}{s.decision_note ? ` · ${s.decision_note}` : ''}</dd></div>}
          <div><dt className="text-gray-500">Products</dt><dd>{d.products.live} live of {d.products.total} · <Link className="text-primary-700 hover:underline" href={`/sellers/${sid}`} target="_blank">public store</Link></dd></div>
        </dl>
      </Card>
      {d.onboarding && (
        <Card title="Onboarding answers">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {Object.entries(d.onboarding as Record<string, unknown>).map(([k, v]) => (
              <div key={k}><dt className="text-gray-500">{k.replace(/_/g, ' ')}</dt><dd className="break-words">{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'string' && v.startsWith('/uploads/') ? <a className="text-primary-700 underline" href={v} target="_blank" rel="noopener noreferrer">View uploaded file</a> : String(v ?? '—')}</dd></div>
            ))}
          </dl>
        </Card>
      )}
      {caps && (
        <Card title="Capabilities">
          <p className="mb-2 text-xs text-gray-500">What this shop may use. Turning one off takes effect immediately.</p>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            {caps.map(c => (
              <label key={c.capability} className="flex items-center justify-between gap-2 rounded-md border border-gray-200 px-3 py-2">
                <span className="font-mono text-xs">{c.capability}{!c.available && <span className="ml-2 text-[10px] uppercase tracking-wide text-gray-400">not built yet</span>}</span>
                <input type="checkbox" checked={c.enabled} onChange={async e => {
                  if (await run(setMsg, () => adminSetSellerCapability(sid, c.capability, e.target.checked), `${c.capability} ${e.target.checked ? 'enabled' : 'disabled'}`)) load();
                }} />
              </label>
            ))}
          </div>
        </Card>
      )}
      {!s.has_account ? <Notice kind="ok">This is a label-only seller without a login. It earns nothing and has no payouts.</Notice> : <>
        <Card title="Decision">
          <div className="space-y-3">
            <input aria-label="Note to the seller" className={`${inputCls} w-full`} maxLength={500} placeholder="Optional note (included in the email to the seller)" value={note} onChange={e => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              {s.status === 'pending' && <>{status('approved', 'Approve')}{status('rejected', 'Reject', 'danger')}</>}
              {s.status === 'approved' && status('suspended', 'Suspend', 'danger')}
              {s.status === 'suspended' && status('approved', 'Reinstate')}
              {s.status === 'rejected' && status('approved', 'Approve after all', 'ghost')}
              {s.status === 'closed' && status('approved', 'Reopen account')}
            </div>
          </div>
        </Card>
        <Card title="Commission">
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act(() => adminSetSellerCommission(sid, rate === '' ? null : Number(rate)), 'Commission saved'); }}>
            <label className="text-sm text-gray-700">Store keeps (%)<input type="number" min="0" max="100" step="0.01" className={`${inputCls} mt-1 block w-32`} value={rate} onChange={e => setRate(e.target.value)} placeholder={`${d.defaultCommission} (default)`} /></label>
            <Button>Save</Button>
          </form>
          <p className="mt-2 text-xs text-gray-500">Blank uses the store-wide rate ({d.defaultCommission}%, set under Settings). A change applies to new orders only; orders already placed keep the rate they were sold at.</p>
        </Card>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Available to pay" value={money(d.balance.available)} hint="past the return window" />
          <Stat label="Pending" value={money(d.balance.pending)} />
          <Stat label="Paid out" value={money(d.balance.paidOut)} />
          <Stat label="Earned in total" value={money(d.balance.lifetime)} hint="after refunds" />
        </div>
        {d.balance.available < 0 && (
          <Notice kind="error">
            This seller owes the store {money(-d.balance.available)} (refunds issued after a payout).{' '}
            <Button variant="ghost" onClick={() => { if (confirm(`Record a clawback of ${money(-d.balance.available)}?`)) act(() => adminRecordClawback(sid, { amount: -d.balance.available }), 'Clawback recorded'); }}>Record clawback</Button>
          </Notice>
        )}
        <Card title="Record a payout">
          <form className="grid gap-3 sm:grid-cols-4" onSubmit={async e => {
            e.preventDefault();
            const amount = Number(pay.amount);
            if (!Number.isFinite(amount) || amount <= 0) { setMsg({ kind: 'error', text: 'Enter a payout amount above zero.' }); return; }
            if (!confirm(`${pay.viaStripe ? 'Send' : 'Record'} a payout of ${money(amount)} to ${s.company_name}? This cannot be undone.`)) return;
            await act(() => adminRecordPayout(sid, { amount, method: pay.viaStripe ? undefined : pay.method, viaStripe: pay.viaStripe || undefined, reference: pay.viaStripe ? undefined : pay.reference || undefined, note: pay.note || undefined }), pay.viaStripe ? 'Transferred through Stripe and the seller notified' : 'Payout recorded and the seller notified', () => setPay({ ...pay, amount: '', reference: '', note: '' }));
          }}>
            <label className="text-sm text-gray-700">Amount<input required type="number" min="0.01" step="0.01" max={Math.max(0.01, d.balance.available)} className={`${inputCls} mt-1 w-full`} value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-4"><input type="checkbox" disabled={!s.stripe_ready} checked={pay.viaStripe} onChange={e => setPay({ ...pay, viaStripe: e.target.checked })} /> Send it through Stripe now {s.stripe_ready ? <span className="text-xs text-green-700">(seller’s account is connected)</span> : <span className="text-xs text-gray-500">({s.stripe_connected ? 'seller has not finished Stripe setup' : 'seller has not connected Stripe'})</span>}</label>
            <label className="text-sm text-gray-700">Method<input required={!pay.viaStripe} disabled={pay.viaStripe} minLength={2} maxLength={40} className={`${inputCls} mt-1 w-full`} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })} /></label>
            <label className="text-sm text-gray-700">Reference<input disabled={pay.viaStripe} maxLength={120} className={`${inputCls} mt-1 w-full`} value={pay.reference} onChange={e => setPay({ ...pay, reference: e.target.value })} placeholder="Transfer id" /></label>
            <label className="text-sm text-gray-700">Note<input maxLength={500} className={`${inputCls} mt-1 w-full`} value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} /></label>
            <div className="sm:col-span-4"><Button disabled={busy || d.balance.available <= 0}>{pay.viaStripe ? 'Pay through Stripe' : 'Record payout'}</Button><span className="ml-3 text-xs text-gray-500">{pay.viaStripe ? 'Moves the money to the seller’s Stripe account from the store’s Stripe balance.' : 'Pay the seller first (bank transfer, PayPal…), then record it here. This does not move any money by itself.'}</span></div>
          </form>
          <div className="mt-4">{d.payouts.length === 0 ? <p className="text-sm text-gray-500">No payouts yet.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Date</th><th className="pr-4">Method</th><th className="pr-4">Reference</th><th className="text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{d.payouts.map((p: any) => <tr key={p.payoutid}><td className="py-2 pr-4">{when(p.createdat)}</td><td className="pr-4">{p.method}</td><td className="pr-4 text-gray-600">{p.reference ?? '—'}{p.note ? ` · ${p.note}` : ''}</td><td className="text-right font-medium">{money(p.amount)}</td></tr>)}</tbody></table></div>
          )}</div>
        </Card>
        <Card title="Recent items sold">
          {d.recent.length === 0 ? <Empty>No orders yet.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><tbody className="divide-y divide-gray-100">{d.recent.map((r: any, i: number) => (
              <tr key={i}><td className="py-2 pr-4"><Link className="text-primary-700 hover:underline" href={`/admin/orders/${r.orderid}`}>#{r.orderid}</Link></td><td className="pr-4">{r.title} &times; {r.quantity}</td><td className="pr-4"><Badge value={r.fulfilment_status === 'Pending' ? 'Pending' : r.fulfilment_status} /></td><td className="text-right">{money(r.seller_earning)}</td></tr>
            ))}</tbody></table></div>
          )}
        </Card>
      </>}
    </div>
  );
}
