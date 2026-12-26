"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminDrafts, adminDraft, adminCreateDraft, adminAddDraftItem, adminSetDraftItemQuantity,
  adminRemoveDraftItem, adminConvertDraft, adminCancelDraft, adminDeleteDraft, adminUpdateDraft,
  adminPosProducts, adminPosCustomers,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const TERMS = [
  { value: 'invoice', label: 'Invoice me (pay later)' },
  { value: 'cod', label: 'Cash on delivery' },
  { value: 'card_link', label: 'Customer pays by card' },
];

export default function AdminDrafts() {
  const [drafts, setDrafts] = useState<any[] | null>(null);
  const [status, setStatus] = useState('open');
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ draft: any; items: any[]; pricing: any } | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // new draft form
  const [custQ, setCustQ] = useState('');
  const [custResults, setCustResults] = useState<any[]>([]);
  const [customer, setCustomer] = useState<{ userid: number; email: string; username?: string } | null>(null);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [terms, setTerms] = useState('invoice');

  // add-item search
  const [prodQ, setProdQ] = useState('');
  const [prodResults, setProdResults] = useState<any[]>([]);
  const [coupon, setCoupon] = useState('');

  const load = useCallback(async () => {
    const r = await adminDrafts(status);
    if (r.status === 200) setDrafts(r.data.drafts); else setMsg({ kind: 'error', text: r.error ?? 'Could not load drafts' });
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const loadDetail = useCallback(async (id: number) => {
    const r = await adminDraft(id);
    if (r.status === 200) { setDetail(r.data); setCoupon(r.data.draft.coupon_code ?? ''); }
    else setMsg({ kind: 'error', text: r.error ?? 'Could not load that draft' });
  }, []);
  useEffect(() => { setDetail(null); if (selected) loadDetail(selected); }, [selected, loadDetail]);

  useEffect(() => {
    if (custQ.trim().length < 2) { setCustResults([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      const r = await adminPosCustomers(custQ.trim());
      if (live && r.status === 200) setCustResults(r.data.customers ?? []);
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [custQ]);

  useEffect(() => {
    if (prodQ.trim().length < 2) { setProdResults([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      const r = await adminPosProducts(prodQ.trim());
      if (live && r.status === 200) setProdResults(r.data.products ?? []);
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [prodQ]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: any = { note: note.trim() || undefined, paymentTerms: terms };
    if (customer) body.userid = customer.userid;
    else if (email.trim()) body.email = email.trim();
    if (!body.userid && !body.email) { setMsg({ kind: 'error', text: 'Choose a customer, or enter an email address.' }); setBusy(false); return; }
    const r = await adminCreateDraft(body);
    if (r.status === 201) {
      setMsg({ kind: 'ok', text: 'Draft created. Add items to it below.' });
      setCustomer(null); setEmail(''); setNote(''); setCustQ(''); setCustResults([]);
      setSelected(r.data.draft.draftid);
      await load();
    } else setMsg({ kind: 'error', text: r.error ?? 'Could not create the draft' });
    setBusy(false);
  };

  const addItem = async (productid: number) => {
    if (!selected) return;
    await run(setMsg, () => adminAddDraftItem(selected, { productid, quantity: 1 }), 'Item added');
    setProdQ(''); setProdResults([]);
    await loadDetail(selected);
    await load();
  };

  const editable = detail?.draft.status === 'open';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Draft orders</h1>
        <p className="mt-1 text-sm text-gray-600">
          Write an order the store has taken by phone, on account or on behalf of a customer. A draft holds no stock and
          owes nothing until you convert it, which then behaves exactly like a normal checkout.
        </p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="New draft">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
          <div className="text-sm text-gray-700">
            Customer
            {customer ? (
              <div className="mt-1 flex items-center gap-2 rounded-md bg-gray-50 px-3 py-1.5">
                <span className="flex-1">{customer.username ? `${customer.username} — ` : ''}{customer.email}</span>
                <button type="button" className="text-xs text-primary-700 underline" onClick={() => setCustomer(null)}>change</button>
              </div>
            ) : (
              <div className="relative">
                <input className={`${inputCls} mt-1 w-full`} placeholder="Search by email or name" value={custQ} onChange={e => setCustQ(e.target.value)} />
                {custResults.length > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
                    {custResults.map(c => (
                      <li key={c.userid}>
                        <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => { setCustomer(c); setCustQ(''); setCustResults([]); }}>
                          {c.username ? `${c.username} — ` : ''}{c.email}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <label className="text-sm text-gray-700">Or an email address
            <input type="email" disabled={!!customer} className={`${inputCls} mt-1 w-full disabled:bg-gray-100`} placeholder="buyer@example.com" value={email} onChange={e => setEmail(e.target.value)} />
            <span className="mt-1 block text-xs text-gray-500">A draft needs a customer before it can be converted, because that is who it ships to.</span>
          </label>
          <label className="text-sm text-gray-700">Payment
            <select className={`${inputCls} mt-1 w-full`} value={terms} onChange={e => setTerms(e.target.value)}>
              {TERMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-700">Note <span className="text-xs text-gray-500">(internal)</span>
            <input maxLength={2000} className={`${inputCls} mt-1 w-full`} placeholder="Called in by Priya, ship express" value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <div className="sm:col-span-2"><Button disabled={busy}>Create draft</Button></div>
        </form>
      </Card>

      <Card title="Drafts" action={
        <select className={`${inputCls}`} value={status} onChange={e => { setStatus(e.target.value); setSelected(null); }}>
          <option value="open">Open</option><option value="converted">Converted</option><option value="cancelled">Cancelled</option>
        </select>
      }>
        {!drafts ? <Empty>Loading&hellip;</Empty> : drafts.length === 0 ? <Empty>No {status} drafts.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Customer</th><th className="pr-4">Items</th><th className="pr-4">Total</th><th className="pr-4">Payment</th><th className="pr-4">Created</th><th className="pr-4">Status</th><th /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {drafts.map(d => (
                  <tr key={d.draftid}>
                    <td className="py-2 pr-4">
                      <button className="text-left font-medium text-primary-700 hover:underline" onClick={() => setSelected(d.draftid)}>{d.username ?? d.contact ?? 'No customer'}</button>
                      {d.note && <div className="text-xs text-gray-500">{d.note}</div>}
                    </td>
                    <td className="pr-4">{d.line_count} line{d.line_count === 1 ? '' : 's'} / {d.unit_count}</td>
                    <td className="pr-4">{d.quoted_total !== null ? money(d.quoted_total) : <span className="text-gray-400">—</span>}</td>
                    <td className="pr-4 text-xs">{TERMS.find(t => t.value === d.payment_terms)?.label ?? d.payment_terms}</td>
                    <td className="pr-4 text-xs text-gray-500">{when(d.createdat)}</td>
                    <td className="pr-4"><Badge value={d.status === 'converted' ? 'Confirmed' : d.status === 'cancelled' ? 'Cancelled' : 'Pending'} /></td>
                    <td className="space-x-2 text-right whitespace-nowrap">
                      <Button variant="ghost" onClick={() => setSelected(d.draftid)}>Open</Button>
                      {d.status === 'open' && <Button variant="ghost" onClick={async () => { if (confirm('Cancel this draft? No order will be created.') && await run(setMsg, () => adminCancelDraft(d.draftid), 'Draft cancelled')) { await load(); if (selected === d.draftid) await loadDetail(d.draftid); } }}>Cancel</Button>}
                      {d.status !== 'converted' && <Button variant="danger" onClick={async () => { if (confirm('Delete this draft?') && await run(setMsg, () => adminDeleteDraft(d.draftid), 'Draft deleted')) { if (selected === d.draftid) setSelected(null); await load(); } }}>Delete</Button>}
                      {d.converted_orderid && <a className="text-xs text-primary-700 underline" href={`/admin/orders/${d.converted_orderid}`}>Order #{d.converted_orderid}</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && detail && (
        <Card title={`Draft #${detail.draft.draftid}`} action={<Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>}>
          <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs uppercase text-gray-500">Customer</dt><dd>{detail.draft.username ?? detail.draft.contact ?? '—'}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Payment</dt><dd>{TERMS.find(t => t.value === detail.draft.payment_terms)?.label}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Status</dt><dd><Badge value={detail.draft.status === 'converted' ? 'Confirmed' : detail.draft.status === 'cancelled' ? 'Cancelled' : 'Pending'} /></dd></div>
          </dl>

          {editable && (
            <div className="mb-4 grid gap-2 sm:grid-cols-2">
              <div className="relative">
                <label className="text-sm text-gray-700">Add a product
                  <input className={`${inputCls} mt-1 w-full`} placeholder="Search products by title or SKU" value={prodQ} onChange={e => setProdQ(e.target.value)} />
                </label>
                {prodResults.length > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-md border border-gray-200 bg-white shadow-lg">
                    {prodResults.map(p => (
                      <li key={p.productid}>
                        <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => addItem(p.productid)}>
                          {p.title} <span className="text-xs text-gray-500">{money(p.discount)} · {p.stock} in stock</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex items-end gap-2">
                <label className="flex-1 text-sm text-gray-700">Coupon code
                  <input className={`${inputCls} mt-1 w-full`} placeholder="Optional" value={coupon} onChange={e => setCoupon(e.target.value)} />
                </label>
                <Button variant="ghost" disabled={busy} onClick={async () => { if (await run(setMsg, () => adminUpdateDraft(detail.draft.draftid, { couponCode: coupon.trim() }), 'Draft updated')) { await loadDetail(detail.draft.draftid); await load(); } }}>Apply</Button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Item</th><th className="pr-4">Qty</th><th className="pr-4">Unit</th><th className="pr-4">Total</th><th /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {detail.items.length === 0
                  ? <tr><td colSpan={5} className="py-6 text-center text-gray-500">No items yet.</td></tr>
                  : detail.items.map(i => (
                    <tr key={i.draftitemid}>
                      <td className="py-2 pr-4">{i.title}</td>
                      <td className="pr-4">
                        {editable ? (
                          <input type="number" min={0} max={99} defaultValue={i.quantity} className={`${inputCls} w-16`}
                            onBlur={async e => {
                              const q = Number(e.target.value);
                              if (q === i.quantity) return;
                              await run(setMsg, () => adminSetDraftItemQuantity(detail.draft.draftid, i.draftitemid, q), 'Quantity updated');
                              await loadDetail(detail.draft.draftid); await load();
                            }} />
                        ) : i.quantity}
                      </td>
                      <td className="pr-4">{money(i.unit_price)}</td>
                      <td className="pr-4">{money(Number(i.unit_price) * i.quantity)}</td>
                      <td className="text-right">{editable && <Button variant="danger" onClick={async () => { if (await run(setMsg, () => adminRemoveDraftItem(detail.draft.draftid, i.draftitemid), 'Item removed')) { await loadDetail(detail.draft.draftid); await load(); } }}>Remove</Button>}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {detail.pricing && (
            <dl className="mt-4 ml-auto grid w-full max-w-xs gap-1 text-sm">
              <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd>{money(detail.pricing.subtotal)}</dd></div>
              {detail.pricing.discount > 0 && <div className="flex justify-between"><dt className="text-gray-600">Discount</dt><dd>-{money(detail.pricing.discount)}</dd></div>}
              <div className="flex justify-between"><dt className="text-gray-600">Shipping</dt><dd>{money(detail.pricing.shipping)}</dd></div>
              {detail.pricing.codFee > 0 && <div className="flex justify-between"><dt className="text-gray-600">COD fee</dt><dd>{money(detail.pricing.codFee)}</dd></div>}
              <div className="flex justify-between"><dt className="text-gray-600">Tax</dt><dd>{money(detail.pricing.tax)}</dd></div>
              <div className="flex justify-between border-t border-gray-200 pt-1 font-semibold"><dt>Total</dt><dd>{money(detail.pricing.total)}</dd></div>
            </dl>
          )}
          {!detail.pricing && editable && detail.items.length > 0 && (
            <p className="mt-3 text-sm text-amber-700">This draft cannot be priced: a line may be out of stock, priced on request, or the coupon may not apply. Fix it before converting.</p>
          )}

          {editable && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={busy || !detail.items.length} onClick={async () => {
                if (!confirm(`Convert this draft into a real order? Stock will be taken and the order will appear in your orders.`)) return;
                const r = await adminConvertDraft(detail.draft.draftid);
                if (r.status === 200) { setMsg({ kind: 'ok', text: `Order #${r.data.orderid} created` }); await load(); setSelected(null); }
                else setMsg({ kind: 'error', text: r.error ?? 'Could not convert the draft' });
              }}>Convert to order</Button>
              <span className="self-center text-xs text-gray-500">Conversion reserves stock, consumes the coupon and records what is owed.</span>
            </div>
          )}
          {detail.draft.converted_orderid && (
            <p className="mt-4 text-sm">Converted to <a className="text-primary-700 underline" href={`/admin/orders/${detail.draft.converted_orderid}`}>order #{detail.draft.converted_orderid}</a>.</p>
          )}
        </Card>
      )}
    </div>
  );
}
