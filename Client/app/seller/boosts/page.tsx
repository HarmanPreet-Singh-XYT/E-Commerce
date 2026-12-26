"use client"
import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import { sellerBoosts, sellerCancelBoost, sellerCreateBoost, sellerProducts } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, money, run, when } from '@/components/Admin/ui';

const badge = (s: string) => s === 'active' ? 'Confirmed' : s === 'cancelled' ? 'Cancelled' : 'Requested';

export default function SellerBoosts() {
  const [data, setData] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [f, setF] = useState({ productid: '', daily_rate: '2', days: '7' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await sellerBoosts();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load boosts' });
    // The boost picker needs every product, not just the first page of 20.
    const all: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const p = await sellerProducts({ page });
      if (p.status !== 200) { if (page === 1) setMsg({ kind: 'error', text: p.error ?? 'Could not load your products' }); break; }
      const list = p.data.products ?? [];
      all.push(...list);
      if (list.length < 20 || all.length >= Number(p.data.total ?? all.length)) break;
    }
    setProducts(all);
  }, []);
  useEffect(() => { load(); }, [load]);

  const total = Number(f.daily_rate) * Number(f.days);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirm(`Start this boost for ${money(total)}? The cost is taken from your available earnings and is not refunded if you stop it early.`)) return;
    setBusy(true);
    if (await run(setMsg, () => sellerCreateBoost({ productid: Number(f.productid), daily_rate: Number(f.daily_rate), days: Number(f.days) }), `Boost started. ${money(total)} was taken from your available earnings.`)) {
      setF({ ...f, productid: '' });
      await load();
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Boosts</h1>
        <p className="mt-1 text-sm text-gray-600">Put a product at the top of the home page with a Sponsored label. The full cost is taken from your available earnings when the boost starts.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && <div className="grid grid-cols-2 gap-3 lg:grid-cols-3"><Stat label="Available earnings" value={money(data.available)} /><Stat label="Spent on boosts" value={money(data.charges)} /><Stat label="Active campaigns" value={data.campaigns.filter((c: any) => c.status === 'active').length} /></div>}
      <Card title="Start a boost">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-gray-700 sm:col-span-2">Product<select required className={`${inputCls} mt-1 w-full`} value={f.productid} onChange={e => setF({ ...f, productid: e.target.value })}><option value="">Choose a product</option>{products.map(p => <option key={p.productid} value={p.productid}>{p.title}</option>)}</select></label>
          <label className="text-sm text-gray-700">Daily rate ($1–$4)<input required type="number" min="1" max="4" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.daily_rate} onChange={e => setF({ ...f, daily_rate: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Days (1–30)<input required type="number" min="1" max="30" step="1" className={`${inputCls} mt-1 w-full`} value={f.days} onChange={e => setF({ ...f, days: e.target.value })} /></label>
          <div className="sm:col-span-4"><Button disabled={busy || !f.productid || total <= 0}>Start boost · {money(total)}</Button></div>
        </form>
      </Card>
      <Card title="Your campaigns">
        {!data ? <Empty>Loading&hellip;</Empty> : data.campaigns.length === 0 ? <Empty>No boosts yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Product</th><th className="pr-4">Dates</th><th className="pr-4">Rate</th><th className="pr-4">Spent</th><th className="pr-4">Views</th><th className="pr-4">Clicks</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.campaigns.map((c: any) => (
              <tr key={c.campaignid}>
                <td className="py-2 pr-4"><div className="flex items-center gap-2">{c.imglink ? <Image src={c.imglink} alt="" width={32} height={32} className="h-8 w-8 rounded object-cover" unoptimized /> : null}<span>{c.title}</span></div></td>
                <td className="pr-4 text-xs text-gray-500">{String(c.starts_on).slice(0, 10)} → {String(c.ends_on).slice(0, 10)}</td>
                <td className="pr-4">{money(c.daily_rate)}/day</td><td className="pr-4">{money(c.charged)}</td><td className="pr-4">{c.impressions}</td><td className="pr-4">{c.clicks}</td>
                <td className="pr-4"><Badge value={badge(c.status)} /> <span className="text-xs capitalize text-gray-500">{c.status}</span></td>
                <td className="text-right">{c.status === 'active' && <Button variant="danger" onClick={async () => { if (confirm('Stop this boost? The charge is not refunded.') && await run(setMsg, () => sellerCancelBoost(c.campaignid), 'Boost stopped')) load(); }}>Stop</Button>}</td>
              </tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
