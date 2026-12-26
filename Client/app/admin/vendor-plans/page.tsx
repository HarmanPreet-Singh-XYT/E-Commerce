"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminCreateVendorPlan, adminDeleteVendorPlan, adminSetSellerPlan, adminUpdateVendorPlan, adminVendorPlans, adminVendorSubscriptions,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

const blank = { name: '', monthlyFee: '0', commissionPercent: '10', productLimit: '', staffLimit: '', trialDays: '0', active: true };

export default function VendorPlans() {
  const [plans, setPlans] = useState<any[] | null>(null);
  const [sellers, setSellers] = useState<any[]>([]);
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([adminVendorPlans(), adminVendorSubscriptions()]);
    if (p.status === 200) setPlans(p.data.plans); else setMsg({ kind: 'error', text: p.error ?? 'Could not load plans' });
    if (s.status === 200) setSellers(s.data.sellers);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const num = (v: string) => (v === '' ? null : Number(v));
    const body = {
      name: f.name.trim(), monthlyFee: Number(f.monthlyFee), commissionPercent: Number(f.commissionPercent),
      productLimit: num(f.productLimit), staffLimit: num(f.staffLimit), trialDays: Number(f.trialDays), active: f.active,
    };
    const ok = editing
      ? await run(setMsg, () => adminUpdateVendorPlan(editing.planid, body), `${f.name} saved`)
      : await run(setMsg, () => adminCreateVendorPlan(body), `${f.name} created`);
    if (ok) { setF(blank); setEditing(null); await load(); }
    setBusy(false);
  };

  const edit = (p: any) => {
    setEditing(p);
    setF({ name: p.name, monthlyFee: String(Number(p.monthly_fee)), commissionPercent: String(Number(p.commission_percent)), productLimit: p.product_limit ?? '', staffLimit: p.staff_limit ?? '', trialDays: String(p.trial_days), active: p.active });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const setPlan = async (seller: any, planid: string) => {
    if (!confirm(`Change ${seller.company_name}'s plan to ${planid || 'no plan'}?`)) return;
    if (await run(setMsg, () => adminSetSellerPlan(seller.seller_id, { planid: planid ? Number(planid) : null, status: planid ? (seller.subscription_status ?? 'active') : undefined }), `${seller.company_name}'s plan updated`)) await load();
  };
  const setStatus = async (seller: any, status: string) => {
    if (!seller.planid) return;
    if (!confirm(`Change ${seller.company_name}'s subscription status to ${status}?`)) return;
    if (await run(setMsg, () => adminSetSellerPlan(seller.seller_id, { planid: Number(seller.planid), status }), `${seller.company_name} is now ${status}`)) await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Vendor plans</h1>
        <p className="mt-1 text-sm text-gray-600">Monthly fees, commission and listing limits. A seller&rsquo;s own commission override still wins; otherwise the plan rate applies to new orders.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title={editing ? `Edit ${editing.name}` : 'New plan'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-gray-700">Name<input required maxLength={80} className={`${inputCls} mt-1 w-full`} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Monthly fee<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.monthlyFee} onChange={e => setF({ ...f, monthlyFee: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Commission %<input type="number" min="0" max="100" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.commissionPercent} onChange={e => setF({ ...f, commissionPercent: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Trial days<input type="number" min="0" max="365" className={`${inputCls} mt-1 w-full`} value={f.trialDays} onChange={e => setF({ ...f, trialDays: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Product limit<input type="number" min="0" className={`${inputCls} mt-1 w-full`} placeholder="Unlimited" value={f.productLimit} onChange={e => setF({ ...f, productLimit: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Staff limit<input type="number" min="0" className={`${inputCls} mt-1 w-full`} placeholder="Unlimited" value={f.staffLimit} onChange={e => setF({ ...f, staffLimit: e.target.value })} /></label>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Active</label>
          <div className="flex items-end gap-2"><Button disabled={busy}>{editing ? 'Save plan' : 'Create plan'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}</div>
        </form>
      </Card>

      <Card title="Plans">
        {!plans ? <Empty>Loading&hellip;</Empty> : plans.length === 0 ? <Empty>No plans yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Plan</th><th className="pr-4">Fee</th><th className="pr-4">Commission</th><th className="pr-4">Limits</th><th className="pr-4">Trial</th><th className="pr-4">Sellers</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {plans.map(p => (
                <tr key={p.planid}>
                  <td className="py-2 pr-4 font-medium">{p.name}</td>
                  <td className="pr-4">{money(p.monthly_fee)}/mo</td>
                  <td className="pr-4">{Number(p.commission_percent)}%</td>
                  <td className="pr-4 text-gray-600">{p.product_limit ?? '∞'} products · {p.staff_limit ?? '∞'} staff</td>
                  <td className="pr-4">{p.trial_days} days</td>
                  <td className="pr-4">{p.sellers}</td>
                  <td className="pr-4"><Badge value={p.active ? 'Confirmed' : 'Cancelled'} /></td>
                  <td className="space-x-2 whitespace-nowrap text-right">
                    <Button variant="ghost" onClick={() => edit(p)}>Edit</Button>
                    <Button variant="danger" onClick={async () => { if (confirm(`Delete plan ${p.name}?`) && await run(setMsg, () => adminDeleteVendorPlan(p.planid), 'Plan deleted')) load(); }}>Delete</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>

      <Card title="Seller subscriptions">
        {sellers.length === 0 ? <Empty>No sellers yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Seller</th><th className="pr-4">Plan</th><th className="pr-4">Status</th><th className="pr-4">Products</th><th className="pr-4">Trial ends</th><th className="pr-4">Period ends</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {sellers.map(s => (
                <tr key={s.seller_id}>
                  <td className="py-2 pr-4"><span className="font-medium">{s.company_name}</span><span className="block text-xs text-gray-500">{s.seller_status}</span></td>
                  <td className="pr-4">
                    <select aria-label={`Plan for ${s.company_name}`} className={inputCls} value={s.planid ?? ''} onChange={e => setPlan(s, e.target.value)}>
                      <option value="">No plan</option>
                      {(plans ?? []).filter(p => p.active).map(p => <option key={p.planid} value={p.planid}>{p.name}</option>)}
                    </select>
                  </td>
                  <td className="pr-4">
                    <select aria-label={`Status for ${s.company_name}`} className={inputCls} disabled={!s.planid} value={s.subscription_status ?? ''} onChange={e => setStatus(s, e.target.value)}>
                      <option value="">—</option>
                      {['trial', 'active', 'past_due', 'cancelled'].map(x => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </td>
                  <td className="pr-4">{s.products}{s.product_limit != null ? ` / ${s.product_limit}` : ''}</td>
                  <td className="pr-4">{s.trial_ends ?? '—'}</td>
                  <td className="pr-4">{s.current_period_end ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
