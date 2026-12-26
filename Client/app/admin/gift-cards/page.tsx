"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminDeleteGiftCard, adminAdjustGiftCard, adminCreateGiftCard, adminEditGiftCard, adminGiftCards, adminSetGiftCardActive } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

const blank = { name: '', amount: '25', expiresOn: '', recipientEmail: '', message: '' };

export default function AdminGiftCards() {
  const [cards, setCards] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [delta, setDelta] = useState<Record<number, string>>({});
  const [lastCode, setLastCode] = useState('');

  const load = useCallback(async () => {
    const r = await adminGiftCards();
    if (r.status === 200) setCards(r.data.giftCards); else setMsg({ kind: 'error', text: r.error ?? 'Could not load gift cards' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (editing) {
      const saved = await run(setMsg, () => adminEditGiftCard(editing.cardid, { name: f.name || undefined, expiresOn: f.expiresOn || undefined, recipientEmail: f.recipientEmail || undefined, message: f.message }), 'Gift card saved');
      if (saved) { setEditing(null); setF(blank); await load(); }
      setBusy(false);
      return;
    }
    let code = '';
    const ok = await run(setMsg, async () => {
      const r = await adminCreateGiftCard({
        name: f.name || undefined, amount: Number(f.amount), expiresOn: f.expiresOn || undefined,
        recipientEmail: f.recipientEmail || undefined, message: f.message || undefined,
      });
      if (r.status === 201) code = r.data.code;
      return r;
    }, 'Gift card created');
    if (ok) { setLastCode(code); setMsg({ kind: 'ok', text: `Gift card created. Its code is ${code}: copy it now to send to the customer.` }); setF(blank); await load(); }
    setBusy(false);
  };

  const startEdit = (c: any) => {
    setEditing(c);
    setF({ name: c.cardname ?? '', amount: String(Number(c.balance)), expiresOn: c.expirydate ? String(c.expirydate).slice(0, 10) : '', recipientEmail: c.recipientemail ?? '', message: c.message ?? '' });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const adjust = async (c: any) => {
    const n = Number(delta[c.cardid]);
    if (!n) return;
    if (!confirm(`Adjust the balance of ${c.cardcode} by ${n > 0 ? '+' : ''}${n.toFixed(2)}? This changes real stored value.`)) return;
    if (await run(setMsg, () => adminAdjustGiftCard(c.cardid, n), `Balance ${n > 0 ? 'increased' : 'reduced'} by ${Math.abs(n).toFixed(2)}`)) { setDelta({ ...delta, [c.cardid]: '' }); load(); }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Gift cards</h1>
      {msg && <Notice kind={msg.kind}>{msg.text} {lastCode && msg.kind === 'ok' && <button type="button" className="ml-2 underline" onClick={() => navigator.clipboard?.writeText(lastCode).catch(() => {})}>Copy code</button>}</Notice>}
      <Card title={editing ? `Edit ${editing.cardcode}` : "Issue a gift card"}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-gray-700">Name<input className={`${inputCls} mt-1 w-full`} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Gift card" maxLength={100} /></label>
          <label className="text-sm text-gray-700">Amount ($)<input required disabled={!!editing} type="number" min="1" max="10000" step="0.01" className={`${inputCls} mt-1 w-full disabled:bg-gray-100`} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Expires<input type="date" className={`${inputCls} mt-1 w-full`} value={f.expiresOn} onChange={e => setF({ ...f, expiresOn: e.target.value })} /><span className="text-xs text-gray-500">Blank = one year</span></label>
          <label className="text-sm text-gray-700">Recipient email<input type="email" className={`${inputCls} mt-1 w-full`} value={f.recipientEmail} onChange={e => setF({ ...f, recipientEmail: e.target.value })} placeholder="Optional" /></label>
          <label className="text-sm text-gray-700 sm:col-span-2 lg:col-span-4">Message<input className={`${inputCls} mt-1 w-full`} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} placeholder="Optional" maxLength={500} /></label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4"><Button disabled={busy}>{editing ? "Save changes" : "Create gift card"}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card>
        {!cards ? <Empty>Loading&hellip;</Empty> : cards.length === 0 ? <Empty>No gift cards yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Code</th><th className="pr-4">Balance</th><th className="pr-4">Spent</th><th className="pr-4">Expires</th><th className="pr-4">Recipient</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {cards.map(c => (
                <tr key={c.cardid}>
                  <td className="py-2 pr-4 font-mono font-medium">{c.cardcode}</td>
                  <td className="pr-4">{money(Number(c.balance))}</td>
                  <td className="pr-4">{money(Number(c.spent))}</td>
                  <td className="pr-4">{new Date(c.expirydate).toLocaleDateString()}</td>
                  <td className="pr-4 text-gray-600">{c.recipientemail ?? ''}</td>
                  <td className="pr-4"><Badge value={c.status === 'Active' ? 'Confirmed' : 'Cancelled'} /> <span className="text-xs text-gray-500">{c.status}</span></td>
                  <td className="whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      <input aria-label={`Add or remove balance on ${c.cardcode}`} type="number" step="0.01" className={`${inputCls} w-24`} placeholder="+/- amount" value={delta[c.cardid] ?? ''} onChange={e => setDelta({ ...delta, [c.cardid]: e.target.value })} />
                      <Button variant="ghost" disabled={!Number(delta[c.cardid])} onClick={() => adjust(c)}>Adjust</Button>
                      <Button variant="ghost" onClick={() => startEdit(c)}>Edit</Button>
                      <Button variant="danger" onClick={async () => { if (confirm(`Delete gift card ${c.cardcode}? This cannot be undone.`) && await run(setMsg, () => adminDeleteGiftCard(c.cardid), `${c.cardcode} deleted`)) { if (editing?.cardid === c.cardid) { setEditing(null); setF(blank); } load(); } }}>Delete</Button>
                      <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetGiftCardActive(c.cardid, c.status !== 'Active'), `${c.cardcode} ${c.status === 'Active' ? 'disabled' : 'enabled'}`)) load(); }}>{c.status === 'Active' ? 'Disable' : 'Enable'}</Button></div></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
