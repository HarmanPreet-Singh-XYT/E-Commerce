"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAddCurrency, adminCurrencies, adminRefreshRates, adminUpdateCurrency } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

function Row({ c, base, markup, onChanged, setMsg }: { c: any; base: string; markup: number; onChanged: () => void; setMsg: (m: any) => void }) {
  const isBase = c.code === base;
  const [rate, setRate] = useState(String(Number(c.rate)));
  const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<any>, ok: string) => { setBusy(true); if (await run(setMsg, fn, ok)) onChanged(); setBusy(false); };
  const dirty = Number(rate) !== Number(c.rate);
  return (
    <tr>
      <td className="py-2 pr-4 font-mono font-medium">{c.code}</td>
      <td className="pr-4">{c.name}{c.decimals === 0 ? <span className="ml-1 text-xs text-gray-500">(no cents)</span> : null}</td>
      <td className="pr-4">
        {isBase ? <span className="text-gray-500">1 (store currency)</span> : (
          <div className="flex items-center gap-1">
            <input aria-label={`Rate for ${c.code}`} type="number" min="0" step="any" className={`${inputCls} w-28`} value={rate} onChange={e => setRate(e.target.value)} />
            <Button variant="ghost" disabled={busy || !dirty || !(Number(rate) > 0)} onClick={() => go(() => adminUpdateCurrency(c.code, { rate: Number(rate) }), `${c.code} rate saved`)}>Save</Button>
          </div>
        )}
      </td>
      <td className="pr-4 text-gray-600">{isBase ? '' : Number(c.effective_rate).toPrecision(5)}</td>
      <td className="pr-4 text-xs text-gray-500">{isBase ? '' : <>{when(c.updated_at)} <Badge value={c.source === 'auto' ? 'Confirmed' : 'Pending'} /> {c.source === 'auto' ? 'automatic' : 'by hand'}</>}</td>
      <td>{isBase ? <Badge value="Confirmed" /> : <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`${c.code} on for shoppers`} checked={c.enabled} disabled={busy} onChange={e => go(() => adminUpdateCurrency(c.code, { enabled: e.target.checked }), `${c.code} ${e.target.checked ? 'is now offered to shoppers' : 'is switched off'}`)} /> {c.enabled ? 'On' : 'Off'}</label>}</td>
    </tr>
  );
}

export default function AdminCurrencies() {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState({ code: '', name: '', rate: '', decimals: '2' });
  const load = useCallback(async () => { const r = await adminCurrencies(); if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load currencies' }); }, []);
  useEffect(() => { void load(); }, [load]);
  const refresh = async () => {
    setBusy(true); setMsg(null);
    const r = await adminRefreshRates();
    if (r.status === 200) { setMsg({ kind: 'ok', text: r.data.updated ? `Updated ${r.data.updated} rate${r.data.updated === 1 ? '' : 's'}: ${r.data.codes.join(', ')}.` : 'The rates service had nothing new for the currencies in the list.' }); await load(); }
    else setMsg({ kind: 'error', text: r.error ?? 'Could not reach the rates service.' });
    setBusy(false);
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    if (await run(setMsg, () => adminAddCurrency({ code: n.code.toUpperCase(), name: n.name, rate: Number(n.rate), decimals: n.decimals === '0' ? 0 : 2 }), `${n.code.toUpperCase()} added (switched off until you turn it on)`)) { setN({ code: '', name: '', rate: '', decimals: '2' }); await load(); }
    setBusy(false);
  };
  return (
    <div className="max-w-5xl space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Currencies</h1>
        <p className="mt-1 text-sm text-gray-600">Prices, seller earnings and payouts stay in <strong>{data?.base ?? 'the store currency'}</strong>. A currency you switch on lets shoppers see prices in it and pay by card (or cash on delivery) in it; Stripe settles the money to you. The rate is how many units of that currency one {data?.base ?? 'store-currency unit'} is worth. Orders keep the rate they were paid at, so refunds go back in the same amount.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Currencies" action={<Button variant="ghost" disabled={busy} onClick={refresh}>Update rates now</Button>}>
        {!data ? <Empty>Loading&hellip;</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Code</th><th className="pr-4">Name</th><th className="pr-4">Rate</th><th className="pr-4">Charged at</th><th className="pr-4">Updated</th><th>For shoppers</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.currencies.map((c: any) => <Row key={c.code} c={c} base={data.base} markup={data.markup} onChanged={load} setMsg={setMsg} />)}</tbody>
          </table></div>
        )}
        {data && <p className="mt-3 text-xs text-gray-500">&ldquo;Charged at&rdquo; is the rate with the {data.markup}% conversion markup added (change it under <a className="underline" href="/admin/settings">Settings</a>). The starting rates are rough: check each one before you switch it on, or press &ldquo;Update rates now&rdquo; if your rates service is set up (see FX_AUTO_REFRESH in the README).</p>}
      </Card>
      <Card title="Add a currency">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-5">
          <label className="text-sm text-gray-700">Code<input required maxLength={3} minLength={3} className={`${inputCls} mt-1 w-full uppercase`} value={n.code} onChange={e => setN({ ...n, code: e.target.value })} placeholder="CZK" /></label>
          <label className="text-sm text-gray-700 sm:col-span-2">Name<input required maxLength={60} className={`${inputCls} mt-1 w-full`} value={n.name} onChange={e => setN({ ...n, name: e.target.value })} placeholder="Czech koruna" /></label>
          <label className="text-sm text-gray-700">Rate<input required type="number" min="0" step="any" className={`${inputCls} mt-1 w-full`} value={n.rate} onChange={e => setN({ ...n, rate: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Smallest unit<select className={`${inputCls} mt-1 w-full`} value={n.decimals} onChange={e => setN({ ...n, decimals: e.target.value })}><option value="2">Cents (2 decimals)</option><option value="0">Whole units (like yen)</option></select></label>
          <div className="sm:col-span-5"><Button disabled={busy}>Add currency</Button></div>
        </form>
      </Card>
    </div>
  );
}
