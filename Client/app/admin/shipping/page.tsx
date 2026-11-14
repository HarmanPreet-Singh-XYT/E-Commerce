"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminCreateShippingService, adminDeleteShippingRate, adminDeleteShippingService, adminSaveShippingRate,
  adminSetShippingRateActive, adminShippingRates, adminShippingServices, adminUpdateShippingService,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

const blank = { country: '', label: '', rate: '5', free_over: '' };
const blankService = { country: 'US', name: '', rate: '9.99', minDays: '3', maxDays: '5', freeOver: '', sortOrder: '0' };

export default function AdminShipping() {
  const [rates, setRates] = useState<any[] | null>(null);
  const [services, setServices] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [s, setS] = useState(blankService);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [r, sv] = await Promise.all([adminShippingRates(), adminShippingServices()]);
    if (r.status === 200) setRates(r.data.rates); else setMsg({ kind: 'error', text: r.error ?? 'Could not load shipping rates' });
    if (sv.status === 200) setServices(sv.data.services); else setMsg({ kind: 'error', text: sv.error ?? 'Could not load delivery services' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminSaveShippingRate({ country: f.country.trim(), label: f.label || undefined, rate: Number(f.rate), free_over: f.free_over === '' ? null : Number(f.free_over) }), `Rate saved for ${f.country.trim()}`);
    if (ok) { setF(blank); await load(); }
    setBusy(false);
  };

  const saveService = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminCreateShippingService({
      country: s.country.trim().toUpperCase(), name: s.name.trim(), rate: Number(s.rate),
      minDays: Number(s.minDays), maxDays: Number(s.maxDays), freeOver: s.freeOver === '' ? null : Number(s.freeOver), sortOrder: Number(s.sortOrder) || 0,
    }), `${s.name} added for ${s.country.trim().toUpperCase()}`);
    if (ok) { setS({ ...blankService, country: s.country.trim().toUpperCase() }); await load(); }
    setBusy(false);
  };

  const countries = [...new Set((services ?? []).map(x => x.country as string))];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Shipping &amp; delivery</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-600">Set the delivery services shoppers can choose at checkout. A country with services uses them; a country without falls back to the single rate below.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="Delivery services (checkout options)">
        <form onSubmit={saveService} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <label className="text-sm text-gray-700">Country code<input required maxLength={56} className={`${inputCls} mt-1 w-full`} value={s.country} onChange={e => setS({ ...s, country: e.target.value })} placeholder="US" /></label>
          <label className="text-sm text-gray-700">Service name<input required maxLength={60} className={`${inputCls} mt-1 w-full`} value={s.name} onChange={e => setS({ ...s, name: e.target.value })} placeholder="Express" /></label>
          <label className="text-sm text-gray-700">Cost ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={s.rate} onChange={e => setS({ ...s, rate: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Min days<input required type="number" min="0" className={`${inputCls} mt-1 w-full`} value={s.minDays} onChange={e => setS({ ...s, minDays: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Max days<input required type="number" min="0" className={`${inputCls} mt-1 w-full`} value={s.maxDays} onChange={e => setS({ ...s, maxDays: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Service free-shipping threshold ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={s.freeOver} onChange={e => setS({ ...s, freeOver: e.target.value })} placeholder="Uses the store-wide offer" /></label>
          <div className="flex items-end"><Button disabled={busy}>Add service</Button></div>
        </form>
        <div className="mt-5">
          {!services ? <Empty>Loading&hellip;</Empty> : services.length === 0 ? <Empty>No delivery services yet. The single-rate fallback below is used everywhere.</Empty> : (
            <div className="space-y-5">
              {countries.map(country => (
                <div key={country}>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{country}</h3>
                  <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Service</th><th className="pr-4">Cost</th><th className="pr-4">Delivery</th><th className="pr-4">Free over</th><th className="pr-4">Status</th><th /></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {services.filter(x => x.country === country).map(x => (
                        <tr key={x.serviceid}>
                          <td className="py-2 pr-4 font-medium">{x.name}</td>
                          <td className="pr-4">{money(x.rate)}</td>
                          <td className="pr-4 text-gray-600">{x.min_days}–{x.max_days} days</td>
                          <td className="pr-4">{x.free_over === null ? 'Never' : money(x.free_over)}</td>
                          <td className="pr-4"><Badge value={x.active ? 'Confirmed' : 'Cancelled'} /> <span className="text-xs text-gray-500">{x.active ? 'Active' : 'Hidden'}</span></td>
                          <td className="space-x-2 whitespace-nowrap">
                            <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateShippingService(x.serviceid, { active: !x.active }), `${x.name} ${x.active ? 'hidden' : 'shown'}`)) load(); }}>{x.active ? 'Hide' : 'Show'}</Button>
                            <Button variant="ghost" onClick={async () => { if (confirm(`Remove ${x.name} for ${x.country}?`) && await run(setMsg, () => adminDeleteShippingService(x.serviceid), 'Service removed')) load(); }}>Delete</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card title="Single rate fallback">
        <p className="mb-3 text-sm text-gray-600">Used for countries with no delivery services. Use <code className="rounded-sm bg-gray-100 px-1">*</code> for an everywhere-else default. With no rows at all, the server&rsquo;s <code className="rounded-sm bg-gray-100 px-1">SHIPPING_FLAT</code> setting applies.</p>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm text-gray-700">Country (or *)<input required maxLength={56} className={`${inputCls} mt-1 w-full`} value={f.country} onChange={e => setF({ ...f, country: e.target.value })} placeholder="India" /></label>
          <label className="text-sm text-gray-700">Label<input maxLength={100} className={`${inputCls} mt-1 w-full`} value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="Standard" /></label>
          <label className="text-sm text-gray-700">Shipping cost ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.rate} onChange={e => setF({ ...f, rate: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Free over ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.free_over} onChange={e => setF({ ...f, free_over: e.target.value })} placeholder="Never" /></label>
          <div className="flex items-end"><Button disabled={busy}>Save rate</Button></div>
        </form>
        <div className="mt-4">
          {!rates ? <Empty>Loading&hellip;</Empty> : rates.length === 0 ? <Empty>No rates yet: the flat fallback applies everywhere.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Destination</th><th className="pr-4">Label</th><th className="pr-4">Cost</th><th className="pr-4">Free over</th><th className="pr-4">Status</th><th /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {rates.map(r => (
                  <tr key={r.rateid}>
                    <td className="py-2 pr-4 font-medium">{r.country === '*' ? 'Everywhere else (*)' : r.country}</td>
                    <td className="pr-4 text-gray-600">{r.label ?? ''}</td>
                    <td className="pr-4">{money(r.rate)}</td>
                    <td className="pr-4">{r.free_over === null ? 'Never' : money(r.free_over)}</td>
                    <td className="pr-4"><Badge value={r.active ? 'Confirmed' : 'Cancelled'} /> <span className="text-xs text-gray-500">{r.active ? 'Active' : 'Disabled'}</span></td>
                    <td className="space-x-2 whitespace-nowrap">
                      <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetShippingRateActive(r.rateid, !r.active), `${r.country} ${r.active ? 'disabled' : 'enabled'}`)) load(); }}>{r.active ? 'Disable' : 'Enable'}</Button>
                      <Button variant="ghost" onClick={async () => { if (confirm(`Delete the rate for ${r.country}?`) && await run(setMsg, () => adminDeleteShippingRate(r.rateid), 'Rate deleted')) load(); }}>Delete</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
      </Card>
    </div>
  );
}
