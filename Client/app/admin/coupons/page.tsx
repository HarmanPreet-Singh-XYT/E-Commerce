"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCoupons, adminCreateCoupon, adminDeleteCoupon, adminEditCoupon, adminSetCouponActive } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

type Kind = 'percentage' | 'fixed' | 'free_shipping';
const blank = { code: '', description: '', discounttype: 'percentage' as Kind, discountpercentage: '10', discountamount: '', label: '', maxdiscountamount: '', minpurchaseamount: '', validuntil: '', usage_limit: '', is_public: true };
const kindOf = (c: any): Kind => (c.discounttype === 'fixed' || c.discounttype === 'free_shipping' ? c.discounttype : c.free_shipping ? 'free_shipping' : 'percentage');
const localDate = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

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
    const body = {
      description: f.description || undefined, discounttype: f.discounttype,
      discountpercentage: f.discounttype === 'percentage' ? Number(f.discountpercentage) : 0,
      discountamount: f.discounttype === 'fixed' ? num(f.discountamount) : null,
      label: f.label.trim() || null,
      free_shipping: f.discounttype === 'free_shipping',
      maxdiscountamount: num(f.maxdiscountamount), minpurchaseamount: num(f.minpurchaseamount),
      // A date picked in the admin's timezone means the end of that local day, not UTC midnight.
      validuntil: f.validuntil ? new Date(`${f.validuntil}T23:59:59`).toISOString() : null, usage_limit: num(f.usage_limit),
      is_public: f.is_public,
    };
    const ok = editing
      ? await run(setMsg, () => adminEditCoupon(editing.couponid, body), `Coupon ${editing.code} saved`)
      : await run(setMsg, () => adminCreateCoupon({ code: f.code, ...body }), `Coupon ${f.code.toUpperCase()} created`);
    if (ok) { setF(blank); setEditing(null); await load(); }
    setBusy(false);
  };

  const startEdit = (c: any) => {
    setEditing(c);
    const kind = kindOf(c);
    setF({
      code: c.code, description: c.description ?? '', discounttype: kind,
      discountpercentage: kind === 'percentage' ? String(Number(c.discountpercentage ?? 0)) : '10',
      discountamount: kind === 'fixed' && c.discountamount != null ? String(Number(c.discountamount)) : '',
      label: c.label ?? '', maxdiscountamount: c.maxdiscountamount ?? '', minpurchaseamount: c.minpurchaseamount ?? '',
      validuntil: localDate(c.validuntil), usage_limit: c.usage_limit ?? '', is_public: c.is_public,
    });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const discountText = (c: any) => {
    const kind = kindOf(c);
    if (kind === 'free_shipping') return 'Free shipping';
    if (kind === 'fixed') return `${money(c.discountamount ?? 0)} off`;
    return `${Number(c.discountpercentage)}%${c.maxdiscountamount ? ` (max ${money(c.maxdiscountamount)})` : ''}${c.free_shipping ? ' + free shipping' : ''}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Coupons</h1>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title={editing ? `Edit coupon ${editing.code}` : 'New coupon'}>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-gray-700">Code<input required disabled={!!editing} className={`${inputCls} mt-1 w-full uppercase disabled:bg-gray-100`} value={f.code} onChange={e => setF({ ...f, code: e.target.value })} placeholder="SPRING10" pattern="[A-Za-z0-9_\-]{3,50}" /></label>
          <label className="text-sm text-gray-700">Type
            <select className={`${inputCls} mt-1 w-full`} value={f.discounttype} onChange={e => setF({ ...f, discounttype: e.target.value as Kind })}>
              <option value="percentage">Percentage off</option>
              <option value="fixed">Fixed amount off</option>
              <option value="free_shipping">Free shipping</option>
            </select></label>
          {f.discounttype === 'percentage' && <label className="text-sm text-gray-700">Discount %<input required type="number" min="0" max="100" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.discountpercentage} onChange={e => setF({ ...f, discountpercentage: e.target.value })} /></label>}
          {f.discounttype === 'fixed' && <label className="text-sm text-gray-700">Amount off ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.discountamount} onChange={e => setF({ ...f, discountamount: e.target.value })} /></label>}
          <label className="text-sm text-gray-700">Label<input maxLength={40} className={`${inputCls} mt-1 w-full`} value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="Flash sale" /></label>
          <label className="text-sm text-gray-700">Max discount ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.maxdiscountamount} onChange={e => setF({ ...f, maxdiscountamount: e.target.value })} placeholder="No cap" /></label>
          <label className="text-sm text-gray-700">Min purchase ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.minpurchaseamount} onChange={e => setF({ ...f, minpurchaseamount: e.target.value })} placeholder="None" /></label>
          <label className="text-sm text-gray-700">Expires<input type="date" className={`${inputCls} mt-1 w-full`} value={f.validuntil} onChange={e => setF({ ...f, validuntil: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Total uses<input type="number" min="1" step="1" className={`${inputCls} mt-1 w-full`} value={f.usage_limit} onChange={e => setF({ ...f, usage_limit: e.target.value })} placeholder="Unlimited" /></label>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.is_public} onChange={e => setF({ ...f, is_public: e.target.checked })} /> Anyone can use it</label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4"><Button disabled={busy}>{editing ? 'Save changes' : 'Create coupon'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card>
        {!coupons ? <Empty>Loading&hellip;</Empty> : coupons.length === 0 ? <Empty>No coupons yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Code</th><th className="pr-4">Discount</th><th className="pr-4">Rules</th><th className="pr-4">Used</th><th className="pr-4">Given to</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {coupons.map(c => (
                <tr key={c.couponid}>
                  <td className="py-2 pr-4 font-mono font-medium">{c.code}{c.label && <span className="ml-2 rounded-full bg-primary-100 px-2 py-0.5 text-xs font-sans text-primary-700">{c.label}</span>}</td>
                  <td className="pr-4">{discountText(c)}</td>
                  <td className="pr-4 text-gray-600">{c.minpurchaseamount ? `Min ${money(c.minpurchaseamount)}. ` : ''}{c.validuntil ? `Until ${new Date(c.validuntil).toLocaleDateString()}. ` : ''}{c.is_public ? 'Public' : 'Assigned only'}</td>
                  <td className="pr-4">{c.used_count}{c.usage_limit ? ` / ${c.usage_limit}` : ''}</td>
                  <td className="pr-4 text-gray-600">{c.is_public ? 'Everyone' : `${c.holders} customer${c.holders === 1 ? '' : 's'}`}</td>
                  <td className="pr-4">{(() => {
                    const expired = !!c.validuntil && new Date(c.validuntil).getTime() < Date.now();
                    return expired ? <Badge value="Pending" label="Expired" /> : c.active ? <Badge value="Delivered" label="Active" /> : <Badge value="Cancelled" label="Disabled" />;
                  })()}</td>
                  <td className="whitespace-nowrap text-right"><Button variant="ghost" onClick={() => startEdit(c)}>Edit</Button>{' '}<Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetCouponActive(c.couponid, !c.active), `${c.code} ${c.active ? 'disabled' : 'enabled'}`)) load(); }}>{c.active ? 'Disable' : 'Enable'}</Button>{' '}<Button variant="dangerGhost" onClick={async () => { if (confirm(`Delete coupon ${c.code}? Customers who were given it lose it.`) && await run(setMsg, () => adminDeleteCoupon(c.couponid), `${c.code} deleted`)) { if (editing?.couponid === c.couponid) { setEditing(null); setF(blank); } load(); } }}>Delete</Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
