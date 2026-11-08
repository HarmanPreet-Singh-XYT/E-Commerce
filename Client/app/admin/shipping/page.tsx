"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminDeleteShippingRate, adminSaveShippingRate, adminSetShippingRateActive, adminShippingRates } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, money, run } from '@/components/Admin/ui';

const blank = { country: '', label: '', rate: '5', free_over: '' };

export default function AdminShipping() {
  const [rates, setRates] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminShippingRates();
    if (r.status === 200) setRates(r.data.rates); else setMsg({ kind: 'error', text: r.error ?? 'Could not load shipping rates' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminSaveShippingRate({ country: f.country.trim(), label: f.label || undefined, rate: Number(f.rate), free_over: f.free_over === '' ? null : Number(f.free_over) }), `Rate saved for ${f.country.trim()}`);
    if (ok) { setF(blank); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Shipping rates</h1>
      <p className="max-w-2xl text-sm text-gray-600">Rates apply by the customer&rsquo;s delivery country. Use <code className="rounded-sm bg-gray-100 px-1">*</code> for a default that covers everywhere without its own rate. With no rates configured, the server&rsquo;s <code className="rounded-sm bg-gray-100 px-1">SHIPPING_FLAT</code> setting is used.</p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Add or update a rate">
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm text-gray-700">Country (or *)<input required maxLength={56} className={`${inputCls} mt-1 w-full`} value={f.country} onChange={e => setF({ ...f, country: e.target.value })} placeholder="India" /></label>
          <label className="text-sm text-gray-700">Label<input maxLength={100} className={`${inputCls} mt-1 w-full`} value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="Standard" /></label>
          <label className="text-sm text-gray-700">Shipping cost ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.rate} onChange={e => setF({ ...f, rate: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Free over ($)<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.free_over} onChange={e => setF({ ...f, free_over: e.target.value })} placeholder="Never" /></label>
          <div className="flex items-end"><Button disabled={busy}>Save rate</Button></div>
        </form>
      </Card>
      <Card>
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
      </Card>
    </div>
  );
}
