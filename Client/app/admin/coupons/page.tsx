"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCoupons, adminCreateCoupon, adminDeleteCoupon, adminEditCoupon, adminSetCouponActive } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

const blank = { code: '', description: '', discountpercentage: '10', maxdiscountamount: '', minpurchaseamount: '', validuntil: '', usage_limit: '', is_public: true, free_shipping: false };

export default function AdminCoupons() {
  const [coupons, setCoupons] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<any>(null);

  const load = useCallback(async () => {
    const r = await adminCoupons();
    if (r.status === 200) setCoupons(r.data.coupons); else setMsg({ kind: 'error', text: r.error ?? 'Could not load coupons' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const num = (v: string) => (v === '' ? null : Number(v));
    const ok = editing ? await run(setMsg, () => adminEditCoupon(editing.couponid, {
      description: f.description, discountpercentage: Number(f.discountpercentage),
      maxdiscountamount: num(f.maxdiscountamount), minpurchaseamount: num(f.minpurchaseamount),
      validuntil: f.validuntil ? new Date(f.validuntil).toISOString() : null, usage_limit: num(f.usage_limit),
      is_public: f.is_public, free_shipping: f.free_shipping,
    }), `Coupon ${editing.code} saved`) : await run(setMsg, () => adminCreateCoupon({
      code: f.code, description: f.description || undefined, discountpercentage: Number(f.discountpercentage),
      maxdiscountamount: num(f.maxdiscountamount), minpurchaseamount: num(f.minpurchaseamount),
      validuntil: f.validuntil ? new Date(f.validuntil).toISOString() : null, usage_limit: num(f.usage_limit),
      is_public: f.is_public, free_shipping: f.free_shipping,
    }), `Coupon ${f.code.toUpperCase()} created`);
    if (ok) { setF(blank); setEditing(null); await load(); }
    setBusy(false);
  };

  const startEdit = (c: any) => {
    setEditing(c);
    setF({ code: c.code, description: c.description ?? '', discountpercentage: String(Number(c.discountpercentage)), maxdiscountamount: c.maxdiscountamount ?? '', minpurchaseamount: c.minpurchaseamount ?? '',
      validuntil: c.validuntil ? new Date(c.validuntil).toISOString().slice(0, 10) : '', usage_limit: c.usage_limit ?? '', is_public: c.is_public, free_shipping: c.free_shipping });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Coupons</h1>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title={editing ? `Edit coupon ${editing.code}` : "New coupon"}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-gray-700">Code<input required disabled={!!editing} className={`${inputCls} mt-1 w-full uppercase disabled:bg-gray-100`} value={f.code} onChange={e => setF({ ...f, code: e.target.value })} placeholder="SPRING10" pattern="[A-Za-z0-9_\-]{3,50}" /></label>
          <label className="text-sm text-gray-700">Discount %<input required type="number" min="0" max="100" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.discountpercentage} onChange={e => setF({ ...f, discountpercentage: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Max discount ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.maxdiscountamount} onChange={e => setF({ ...f, maxdiscountamount: e.target.value })} placeholder="No cap" /></label>
          <label className="text-sm text-gray-700">Min purchase ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.minpurchaseamount} onChange={e => setF({ ...f, minpurchaseamount: e.target.value })} placeholder="None" /></label>
          <label className="text-sm text-gray-700">Expires<input type="date" className={`${inputCls} mt-1 w-full`} value={f.validuntil} onChange={e => setF({ ...f, validuntil: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Total uses<input type="number" min="1" step="1" className={`${inputCls} mt-1 w-full`} value={f.usage_limit} onChange={e => setF({ ...f, usage_limit: e.target.value })} placeholder="Unlimited" /></label>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.is_public} onChange={e => setF({ ...f, is_public: e.target.checked })} /> Anyone can use it</label>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.free_shipping} onChange={e => setF({ ...f, free_shipping: e.target.checked })} /> Free shipping</label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4"><Button disabled={busy}>{editing ? "Save changes" : "Create coupon"}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card>
        {!coupons ? <Empty>Loading&hellip;</Empty> : coupons.length === 0 ? <Empty>No coupons yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Code</th><th className="pr-4">Discount</th><th className="pr-4">Rules</th><th className="pr-4">Used</th><th className="pr-4">Given to</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {coupons.map(c => (
                <tr key={c.couponid}>
                  <td className="py-2 pr-4 font-mono font-medium">{c.code}</td>
                  <td className="pr-4">{Number(c.discountpercentage)}%{c.maxdiscountamount ? ` (max ${money(c.maxdiscountamount)})` : ''}{c.free_shipping ? ' + free shipping' : ''}</td>
                  <td className="pr-4 text-gray-600">{c.minpurchaseamount ? `Min ${money(c.minpurchaseamount)}. ` : ''}{c.validuntil ? `Until ${new Date(c.validuntil).toLocaleDateString()}. ` : ''}{c.is_public ? 'Public' : 'Assigned only'}</td>
                  <td className="pr-4">{c.used_count}{c.usage_limit ? ` / ${c.usage_limit}` : ''}</td>
                  <td className="pr-4 text-gray-600">{c.is_public ? 'Everyone' : `${c.holders} customer${c.holders === 1 ? '' : 's'}`}</td>
                  <td className="pr-4"><Badge value={c.active ? 'Confirmed' : 'Cancelled'} /> <span className="text-xs text-gray-500">{c.active ? 'Active' : 'Disabled'}</span></td>
                  <td className="whitespace-nowrap text-right"><Button variant="ghost" onClick={() => startEdit(c)}>Edit</Button>{' '}<Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetCouponActive(c.couponid, !c.active), `${c.code} ${c.active ? 'disabled' : 'enabled'}`)) load(); }}>{c.active ? 'Disable' : 'Enable'}</Button>{' '}<Button variant="danger" onClick={async () => { if (confirm(`Delete coupon ${c.code}? Customers who were given it lose it.`) && await run(setMsg, () => adminDeleteCoupon(c.couponid), `${c.code} deleted`)) { if (editing?.couponid === c.couponid) { setEditing(null); setF(blank); } load(); } }}>Delete</Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
