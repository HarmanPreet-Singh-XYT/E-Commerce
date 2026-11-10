"use client"
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { sellerProducts } from '@/app/api/seller';
import { adminAdjustStock, adminArchiveProduct, adminDeleteProduct, adminDuplicateProduct, adminUpdateProduct } from '@/app/api/sellerCatalog';
import { Button, Card, Empty, Notice, Pager, inputCls, money, run } from '@/components/Admin/ui';

function Row({ p, onChanged, setMsg }: { p: any; onChanged: () => void; setMsg: (m: any) => void }) {
  const [price, setPrice] = useState(String(p.discount));
  const [delta, setDelta] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const copy = async () => { setBusy(true); const r = await adminDuplicateProduct(p.productid); if (r.status === 201) router.push(`/seller/products/${r.data.productid}`); else { setMsg({ kind: 'error', text: r.error ?? 'Could not copy the product' }); setBusy(false); } };
  const go = async (fn: () => Promise<any>, ok: string) => { setBusy(true); if (await run(setMsg, fn, ok)) { setDelta(''); onChanged(); } setBusy(false); };
  const hidden = p.archived_at;
  return (
    <tr>
      <td className="py-2 pr-4"><div className="flex items-center gap-3">{p.imglink && <img src={p.imglink} alt="" className="h-10 w-10 rounded object-cover" />}<Link className="max-w-xs truncate text-primary-700 hover:underline" href={`/seller/products/${p.productid}`}>{p.title}</Link></div></td>
      <td className="pr-4"><div className="flex items-center gap-1"><input aria-label={`Selling price for ${p.title}`} type="number" step="0.01" min="0" className={`${inputCls} w-24`} value={price} onChange={e => setPrice(e.target.value)} />
        <Button variant="ghost" disabled={busy || Number(price) === Number(p.discount) || price === ''} onClick={() => go(() => adminUpdateProduct(p.productid, { discount: Number(price) }), 'Price updated')}>Save</Button></div>
        <div className="text-xs text-gray-500">list {money(p.price)}</div></td>
      <td className="pr-4"><span className={p.stock === 0 ? 'font-semibold text-red-600' : ''}>{p.stock === 0 ? 'Out of stock' : p.stock}</span></td>
      <td className="pr-4 text-gray-500">{p.sold}</td>
      <td><div className="flex items-center gap-1">
        <input aria-label={`Stock change for ${p.title}`} type="number" step="1" className={`${inputCls} w-20`} placeholder="+/-" value={delta} onChange={e => setDelta(e.target.value)} />
        <Button disabled={busy || !Number.isInteger(Number(delta)) || !Number(delta)} onClick={() => go(() => adminAdjustStock(p.productid, Number(delta)), 'Stock updated')}>Apply</Button>
        <Button variant="ghost" disabled={busy} onClick={() => go(() => adminArchiveProduct(p.productid, !hidden), hidden ? 'Back on sale' : 'Hidden from the store')}>{hidden ? 'Restore' : 'Hide'}</Button>
        <Button variant="ghost" disabled={busy} onClick={copy}>Duplicate</Button>
        {Number(p.sold) === 0 && <Button variant="danger" disabled={busy} onClick={() => { if (confirm(`Delete "${p.title}" for good? This cannot be undone.`)) go(() => adminDeleteProduct(p.productid), 'Product deleted'); }}>Delete</Button>}
      </div>{hidden && p.archive_reason && p.archive_reason !== 'seller' && <div className="mt-1 text-xs text-amber-700">Taken down by the store</div>}</td>
    </tr>
  );
}

export default function SellerProducts() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(''); const [query, setQuery] = useState('');
  const [lowStock, setLowStock] = useState(false); const [archived, setArchived] = useState(false);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await sellerProducts({ page, q: query, lowStock: lowStock || undefined, archived: archived || undefined });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load your products' });
  }, [page, query, lowStock, archived]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold text-gray-900">Your products</h1><span className="flex gap-4"><Link href="/seller/products/import" className="text-sm font-medium text-primary-700 hover:underline">Import CSV</Link><Link href="/seller/products/new" className="text-sm font-medium text-primary-700 hover:underline">Add product</Link></span></div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search products" className={`${inputCls} w-64`} placeholder="Search by title" value={q} onChange={e => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={lowStock} onChange={e => { setPage(1); setLowStock(e.target.checked); }} /> Low stock only</label>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={archived} onChange={e => { setPage(1); setArchived(e.target.checked); }} /> Hidden products</label>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.products.length === 0 ? <Empty>{archived ? 'No hidden products.' : 'No products yet. Add your first one.'}</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Product</th><th className="pr-4">Selling price</th><th className="pr-4">In stock</th><th className="pr-4">Sold</th><th>Stock / visibility</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.products.map((p: any) => <Row key={p.productid} p={p} onChanged={load} setMsg={setMsg} />)}</tbody>
          </table></div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
