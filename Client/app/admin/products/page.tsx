"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAdjustStock, adminArchiveProduct, adminDuplicateProduct, adminProducts, adminUpdateProduct } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Pager, inputCls, money, run } from '@/components/Admin/ui';

function Row({ p, onChanged, setMsg }: { p: any; onChanged: () => void; setMsg: (m: any) => void }) {
  const [price, setPrice] = useState(String(p.discount ?? ''));
  const [delta, setDelta] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = async () => { setBusy(true); const r = await adminDuplicateProduct(p.productid); if (r.status === 201) window.location.href = `/admin/products/${r.data.productid}`; else { setMsg({ kind: 'error', text: r.error ?? 'Could not copy the product' }); setBusy(false); } };
  const dirtyPrice = Number(price) !== Number(p.discount);

  const go = async (fn: () => Promise<any>, ok: string) => { setBusy(true); if (await run(setMsg, fn, ok)) { setDelta(''); onChanged(); } setBusy(false); };
  return (
    <tr>
      <td className="py-2 pr-4 max-w-xs">
        <div className="flex items-center gap-3">
          {p.imglink ? <img src={p.imglink} alt="" className="h-10 w-10 shrink-0 rounded-md border border-gray-200 bg-white object-contain" /> : <span className="h-10 w-10 shrink-0 rounded-md border border-dashed border-gray-300" aria-hidden />}
          <div className="min-w-0">
            <a className="block truncate text-primary-700 hover:underline" title={p.title} href={`/admin/products/${p.productid}`}>{p.title}</a>
            {p.category && <span className="block truncate text-xs text-gray-500">{p.category}</span>}
          </div>
        </div>
      </td>
      <td className="pr-4"><Badge value={p.archived_at ? 'Pending' : p.stock === 0 ? 'Failed' : p.stock <= 10 ? 'Shipped' : 'Delivered'} label={p.archived_at ? 'Archived' : p.stock === 0 ? 'Out of stock' : p.stock <= 10 ? 'Low stock' : 'Active'} /></td>
      <td className="pr-4 text-gray-500">{money(p.price)}</td>
      <td className="pr-4">
        <div className="flex items-center gap-1">
          <input aria-label={`Selling price for ${p.title}`} type="number" step="0.01" min="0" max="99999999" className={`${inputCls} w-24`} value={price} onChange={e => setPrice(e.target.value)} />
          <Button variant="ghost" disabled={busy || !dirtyPrice || price === ''} onClick={() => go(() => adminUpdateProduct(p.productid, { discount: Number(price) }), `Price updated for ${p.title}`)}>Save</Button>
        </div>
      </td>
      <td className="pr-4"><span className={p.stock === 0 ? 'font-semibold text-red-600' : p.stock <= 10 ? 'font-medium text-amber-600' : ''}>{p.stock === 0 ? 'Out of stock' : p.stock}</span></td>
      <td className="pr-4 text-gray-500">{p.sold}</td>
      <td>
        <div className="flex items-center gap-1">
          <input aria-label={`Stock change for ${p.title}`} type="number" step="1" className={`${inputCls} w-24`} placeholder="+/- units" value={delta} onChange={e => setDelta(e.target.value)} />
          <Button disabled={busy || !delta || !Number.isInteger(Number(delta)) || Number(delta) === 0} onClick={() => go(() => adminAdjustStock(p.productid, Number(delta)), `Stock adjusted for ${p.title}`)}>Apply</Button>
        </div>
      </td>
      <td>
        <div className="flex items-center gap-1">
          <Button variant="ghost" disabled={busy} onClick={copy}>Duplicate</Button>
          <Button variant="ghost" disabled={busy} onClick={() => { if (p.archived_at || confirm(`Archive "${p.title}"? It disappears from the store but keeps its order history.`)) go(() => adminArchiveProduct(p.productid, !p.archived_at), p.archived_at ? `${p.title} restored` : `${p.title} archived`); }}>{p.archived_at ? 'Restore' : 'Archive'}</Button>
        </div>
      </td>
    </tr>
  );
}

export default function AdminProducts() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [lowStock, setLowStock] = useState(false);
  const [archived, setArchived] = useState(false);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await adminProducts({ page, q: query, lowStock: lowStock || undefined, archived: archived || undefined });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load products' });
  }, [page, query, lowStock, archived]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold text-gray-900">Products &amp; stock</h1><div className="flex gap-4 text-sm font-medium"><a href="/admin/products/new" className="text-primary-700 hover:underline">Add product</a><a href="/admin/products/import" className="text-primary-700 hover:underline">Import CSV</a><a href="/admin/export/products" className="text-primary-700 hover:underline">Export CSV</a></div></div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search products" className={`${inputCls} w-64`} placeholder="Search by title" value={q} onChange={e => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={lowStock} onChange={e => { setPage(1); setLowStock(e.target.checked); }} /> Low stock only</label>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={archived} onChange={e => { setPage(1); setArchived(e.target.checked); }} /> Show archived</label>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.products.length === 0 ? <Empty>No products match.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Product</th><th className="pr-4">Status</th><th className="pr-4">List price</th><th className="pr-4">Selling price</th><th className="pr-4">In stock</th><th className="pr-4">Sold</th><th className="pr-4">Adjust stock</th><th>Actions</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.products.map((p: any) => <Row key={p.productid} p={p} onChanged={load} setMsg={setMsg} />)}</tbody>
          </table></div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
