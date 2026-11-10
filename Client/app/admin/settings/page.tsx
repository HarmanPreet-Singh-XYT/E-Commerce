"use client"
import { useEffect, useState } from 'react';
import { adminSaveSettings, adminSettings } from '@/app/api/admin';
import { Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';

const FIELDS: { key: string; label: string; help: string; step?: string; blankMeans?: string }[] = [
  { key: 'shippingFlat', label: 'Flat shipping charge', help: 'Charged on every order unless a shipping rate for the country, a coupon, or the free-shipping threshold applies.', step: '0.01' },
  { key: 'freeShippingThreshold', label: 'Free shipping over', help: 'Orders at or above this amount (after discounts) ship free.', step: '0.01', blankMeans: 'Never' },
  { key: 'codFee', label: 'Cash on delivery fee', help: 'Added to cash-on-delivery orders.', step: '0.01' },
  { key: 'taxRatePercent', label: 'Sales tax (%)', help: 'Added to every order, e.g. 8.5.', step: '0.01' },
  { key: 'returnWindowDays', label: 'Return window (days)', help: 'How long after delivery a customer can request a return.', step: '1' },
  { key: 'deliveryDays', label: 'Delivery estimate (days)', help: 'Used for the estimated delivery date on new orders.', step: '1' },
  { key: 'fxMarkupPercent', label: 'Currency conversion markup (%)', help: 'Added to the exchange rate when a customer pays in another currency, to cover the card network’s conversion cost. 0 charges the plain rate.', step: '0.1' },
  { key: 'commissionPercent', label: 'Seller commission (%)', help: 'The share of each seller item’s price the store keeps. A seller can have their own rate, and a change only affects new orders.', step: '0.01' },
  { key: 'lowStockThreshold', label: 'Low-stock warning at', help: 'Products at or below this many units show up under “Low stock”.', step: '1' },
];

export default function AdminSettings() {
  const [data, setData] = useState<any>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = (s: any) => { setData(s); setF(Object.fromEntries(FIELDS.map(x => [x.key, s[x.key].value === null ? '' : String(s[x.key].value)]))); };
  useEffect(() => { adminSettings().then(r => r.status === 200 ? apply(r.data.settings) : setMsg({ kind: 'error', text: r.error ?? 'Could not load settings' })); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    // Only send what changed, so untouched settings keep following the server's configuration.
    const body: Record<string, number | string | null> = {};
    for (const x of FIELDS) {
      const cur = data[x.key].value === null ? '' : String(data[x.key].value);
      if (f[x.key] !== cur) body[x.key] = f[x.key] === '' ? (x.blankMeans ? '' : null) : Number(f[x.key]);
    }
    if (Object.keys(body).length === 0) { setMsg({ kind: 'ok', text: 'Nothing changed.' }); setBusy(false); return; }
    let next: any = null;
    const ok = await run(setMsg, async () => { const r = await adminSaveSettings(body); if (r.status === 200) next = r.data.settings; return r; }, 'Settings saved. They apply to new orders straight away.');
    if (ok && next) apply(next);
    setBusy(false);
  };
  const reset = async (key: string) => {
    let next: any = null;
    if (await run(setMsg, async () => { const r = await adminSaveSettings({ [key]: null }); if (r.status === 200) next = r.data.settings; return r; }, 'Back to the server default')) apply(next);
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Store settings</h1><p className="mt-1 text-sm text-gray-600">Amounts are in {data ? 'your store currency' : '…'}. Currency itself is set in the server configuration.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && <Card><form onSubmit={save} className="space-y-4">
        {FIELDS.map(x => (
          <div key={x.key}>
            <label className="block text-sm font-medium text-gray-800" htmlFor={x.key}>{x.label}</label>
            <div className="mt-1 flex items-center gap-3">
              <input id={x.key} type="number" min="0" step={x.step} className={`${inputCls} w-40`} value={f[x.key] ?? ''} placeholder={x.blankMeans ?? ''} onChange={e => setF({ ...f, [x.key]: e.target.value })} />
              <span className="text-xs text-gray-500">{data[x.key].source === 'admin' ? 'Set here' : data[x.key].source === 'environment' ? 'From server config' : 'Default'}</span>
              {data[x.key].source === 'admin' && <button type="button" className="text-xs font-medium text-primary-700 hover:underline" onClick={() => reset(x.key)}>Use server default</button>}
            </div>
            <p className="mt-1 text-xs text-gray-500">{x.help}{x.blankMeans ? ` Leave blank for: ${x.blankMeans}.` : ''}</p>
          </div>
        ))}
        <Button disabled={busy}>Save settings</Button>
      </form></Card>}
    </div>
  );
}
