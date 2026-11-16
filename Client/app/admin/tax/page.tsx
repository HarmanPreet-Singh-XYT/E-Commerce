"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminTaxRates, adminCreateTaxRate, adminUpdateTaxRate, adminDeleteTaxRate } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const blank = { country: '', region: '', taxClass: 'standard', ratePercent: '', label: 'Tax', effectiveFrom: '' };
const CLASSES = ['standard', 'reduced', 'zero', 'exempt'];

export default function AdminTaxRates() {
  const [data, setData] = useState<{ rates: any[]; fallback: { standard: number; reduced: number }; note: string } | null>(null);
  const [f, setF] = useState({ ...blank });
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminTaxRates();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load tax rates' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (t: any) => {
    setEditing(t.taxrateid);
    setF({
      country: t.country, region: t.region ?? '', taxClass: t.tax_class,
      ratePercent: String(Number(t.rate_percent)), label: t.label ?? 'Tax',
      effectiveFrom: t.effective_from ? String(t.effective_from).slice(0, 10) : '',
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = {
      country: f.country.trim().toUpperCase(), region: f.region.trim() || undefined,
      taxClass: f.taxClass, ratePercent: Number(f.ratePercent), label: f.label.trim() || 'Tax',
      effectiveFrom: f.effectiveFrom || undefined,
    };
    // Country and class identify the rate; changing them means a new row, so edit only the numbers.
    const ok = editing
      ? await run(setMsg, () => adminUpdateTaxRate(editing, {
        ratePercent: body.ratePercent, label: body.label, effectiveFrom: body.effectiveFrom,
      }), 'Tax rate saved')
      : await run(setMsg, () => adminCreateTaxRate(body as any), 'Tax rate added');
    if (ok) { setF({ ...blank }); setEditing(null); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Tax rates</h1>
        <p className="mt-1 text-sm text-gray-600">
          The tax charged depends on where the order ships. A rate belongs to a country and a product tax class.
          Add a state or province to override the country rate for that region only.
        </p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {data && (
        <Notice kind="ok">
          Currently, any destination with no rate here is charged{' '}
          <strong>{data.fallback.standard}%</strong> standard / <strong>{data.fallback.reduced}%</strong> reduced,
          from the store settings. Zero-rated and exempt products are always 0%. {data.note}
        </Notice>
      )}

      <Card title={editing ? 'Edit tax rate' : 'Add a tax rate'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-gray-700">Country
            <input required maxLength={2} disabled={editing !== null} className={`${inputCls} mt-1 w-full uppercase disabled:bg-gray-100`} placeholder="DE or *" value={f.country} onChange={e => setF({ ...f, country: e.target.value })} />
          </label>
          <label className="text-sm text-gray-700">State / province <span className="text-xs text-gray-500">(optional)</span>
            <input maxLength={64} disabled={editing !== null} className={`${inputCls} mt-1 w-full disabled:bg-gray-100`} placeholder="California" value={f.region} onChange={e => setF({ ...f, region: e.target.value })} />
          </label>
          <label className="text-sm text-gray-700">Tax class
            <select disabled={editing !== null} className={`${inputCls} mt-1 w-full disabled:bg-gray-100`} value={f.taxClass} onChange={e => setF({ ...f, taxClass: e.target.value })}>
              {CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-700">Rate %
            <input required type="number" step="0.001" min="0" max="100" className={`${inputCls} mt-1 w-full`} placeholder="19" value={f.ratePercent} onChange={e => setF({ ...f, ratePercent: e.target.value })} />
          </label>
          <label className="text-sm text-gray-700">Label on invoices
            <input maxLength={40} className={`${inputCls} mt-1 w-full`} placeholder="VAT" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} />
          </label>
          <label className="text-sm text-gray-700">Applies from <span className="text-xs text-gray-500">(optional)</span>
            <input type="date" className={`${inputCls} mt-1 w-full`} value={f.effectiveFrom} onChange={e => setF({ ...f, effectiveFrom: e.target.value })} />
          </label>
          <div className="flex gap-2 sm:col-span-3">
            <Button disabled={busy}>{editing ? 'Save rate' : 'Add rate'}</Button>
            {editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF({ ...blank }); }}>Cancel</Button>}
          </div>
        </form>
      </Card>

      <Card title="All rates">
        {!data ? <Empty>Loading&hellip;</Empty> : data.rates.length === 0 ? <Empty>No rates yet. Every destination uses the store-wide percentages above.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Country</th><th className="pr-4">Region</th><th className="pr-4">Class</th><th className="pr-4">Rate</th><th className="pr-4">Label</th><th className="pr-4">From</th><th className="pr-4">Status</th><th /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.rates.map(t => (
                  <tr key={t.taxrateid}>
                    <td className="py-2 pr-4 font-mono">{t.country === '*' ? 'All others' : t.country}</td>
                    <td className="pr-4">{t.region ?? <span className="text-gray-400">Whole country</span>}</td>
                    <td className="pr-4">{t.tax_class}</td>
                    <td className="pr-4">{Number(t.rate_percent)}%</td>
                    <td className="pr-4">{t.label}</td>
                    <td className="pr-4 text-xs text-gray-500">{t.effective_from ? String(t.effective_from).slice(0, 10) : '—'}</td>
                    <td className="pr-4"><Badge value={t.active ? 'Confirmed' : 'Cancelled'} /></td>
                    <td className="space-x-2 text-right whitespace-nowrap">
                      <Button variant="ghost" onClick={() => edit(t)}>Edit</Button>
                      <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateTaxRate(t.taxrateid, { active: !t.active }), t.active ? 'Rate turned off' : 'Rate turned on')) load(); }}>{t.active ? 'Turn off' : 'Turn on'}</Button>
                      <Button variant="danger" onClick={async () => { if (confirm(`Delete the ${t.tax_class} rate for ${t.country === '*' ? 'all other destinations' : t.country}?`) && await run(setMsg, () => adminDeleteTaxRate(t.taxrateid), 'Rate deleted')) load(); }}>Delete</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
