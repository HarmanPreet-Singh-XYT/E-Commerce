"use client"
import { useCallback, useEffect, useState } from 'react';
import { sellerCoupons, sellerCreateCoupon, sellerDeleteCoupon, sellerSetCouponActive } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run, when } from '@/components/Admin/ui';

const blank = { code: '', discountpercentage: '10', minpurchaseamount: '', maxdiscountamount: '', usage_limit: '', validuntil: '' };

export default function SellerCoupons() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await sellerCoupons(); if (r.status === 200) setRows(r.data.coupons); else setMsg({ kind: 'error', text: r.error ?? 'Could not load your coupons' }); }, []);
  useEffect(() => { void load(); }, [load]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const body: Record<string, unknown> = { code: f.code, discountpercentage: Number(f.discountpercentage) };
    if (f.minpurchaseamount) body.minpurchaseamount = Number(f.minpurchaseamount);
    if (f.maxdiscountamount) body.maxdiscountamount = Number(f.maxdiscountamount);
    if (f.usage_limit) body.usage_limit = Number(f.usage_limit);
    if (f.validuntil) body.validuntil = `${f.validuntil}T23:59:59`;
    if (await run(setMsg, () => sellerCreateCoupon(body), 'Coupon created')) { setF(blank); await load(); }
    setBusy(false);
  };
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); if (await run(setMsg, fn, ok)) await load(); setBusy(false); };
  return (
    <div className="max-w-4xl space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Coupons</h1><p className="mt-1 text-sm text-gray-600">A coupon takes a percentage off <strong>your</strong> items in a customer&rsquo;s basket. Anyone with the code can use it once. The discount comes out of your earnings, not the store&rsquo;s.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="New coupon">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-gray-700">Code<input required minLength={3} maxLength={30} className={`${inputCls} mt-1 w-full uppercase`} value={f.code} onChange={set('code')} placeholder="SPRING10" /></label>
          <label className="text-sm text-gray-700">Discount (%)<input required type="number" min={1} max={90} step="0.5" className={`${inputCls} mt-1 w-full`} value={f.discountpercentage} onChange={set('discountpercentage')} /></label>
          <label className="text-sm text-gray-700">Minimum spend on your items<input type="number" min={0} step="0.01" className={`${inputCls} mt-1 w-full`} value={f.minpurchaseamount} onChange={set('minpurchaseamount')} placeholder="None" /></label>
          <label className="text-sm text-gray-700">Largest discount<input type="number" min={0.01} step="0.01" className={`${inputCls} mt-1 w-full`} value={f.maxdiscountamount} onChange={set('maxdiscountamount')} placeholder="No cap" /></label>
          <label className="text-sm text-gray-700">Total uses<input type="number" min={1} className={`${inputCls} mt-1 w-full`} value={f.usage_limit} onChange={set('usage_limit')} placeholder="Unlimited" /></label>
          <label className="text-sm text-gray-700">Last day<input type="date" className={`${inputCls} mt-1 w-full`} value={f.validuntil} onChange={set('validuntil')} /></label>
          <div className="sm:col-span-3"><Button disabled={busy}>Create coupon</Button></div>
        </form>
      </Card>
      <Card>
        {!rows ? <Empty>Loading&hellip;</Empty> : rows.length === 0 ? <Empty>No coupons yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Code</th><th className="pr-4">Discount</th><th className="pr-4">Used</th><th className="pr-4">Until</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{rows.map(c => (
              <tr key={c.couponid}>
                <td className="py-2 pr-4 font-mono font-medium">{c.code}</td>
                <td className="pr-4">{Number(c.discountpercentage)}%{c.maxdiscountamount ? ` (up to ${money(c.maxdiscountamount)})` : ''}{c.minpurchaseamount ? <div className="text-xs text-gray-500">min {money(c.minpurchaseamount)}</div> : null}</td>
                <td className="pr-4">{c.used_count}{c.usage_limit ? ` / ${c.usage_limit}` : ''}</td>
                <td className="pr-4 text-gray-500">{c.validuntil ? when(c.validuntil).split(',')[0] : 'No end'}</td>
                <td className="pr-4"><Badge value={c.active ? 'Confirmed' : 'Cancelled'} /> <span className="text-xs text-gray-500">{c.active ? 'On' : 'Off'}</span></td>
                <td><div className="flex gap-1">
                  <Button variant="ghost" disabled={busy} onClick={() => act(() => sellerSetCouponActive(c.couponid, !c.active), c.active ? 'Coupon switched off' : 'Coupon switched on')}>{c.active ? 'Switch off' : 'Switch on'}</Button>
                  {c.used_count === 0 && <Button variant="danger" disabled={busy} onClick={() => { if (confirm(`Delete ${c.code}?`)) void act(() => sellerDeleteCoupon(c.couponid), 'Coupon deleted'); }}>Delete</Button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
