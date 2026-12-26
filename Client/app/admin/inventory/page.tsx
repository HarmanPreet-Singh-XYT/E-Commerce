"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminCreateLocation, adminCreateTransfer, adminDeleteLocation, adminInventoryList, adminLocations,
  adminSetInventoryLevel, adminSetTransferStatus, adminTransfers, adminUpdateLocation,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const blankLoc = { name: '', address: '', isDefault: false };
const blankTransfer = { fromLocationId: '', toLocationId: '', note: '', productid: '', quantity: '1' };

export default function AdminInventory() {
  const [locs, setLocs] = useState<any[]>([]);
  const [inv, setInv] = useState<any>(null);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [loc, setLoc] = useState('');
  const [locForm, setLocForm] = useState(blankLoc);
  const [t, setT] = useState(blankTransfer);
  const [items, setItems] = useState<{ productid: number; quantity: number }[]>([]);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [l, i, tr] = await Promise.all([adminLocations(), adminInventoryList({ q: query || undefined, location: loc ? Number(loc) : undefined }), adminTransfers()]);
    if (l.status === 200) setLocs(l.data.locations);
    if (i.status === 200) setInv(i.data);
    if (tr.status === 200) setTransfers(tr.data.transfers);
  }, [query, loc]);
  useEffect(() => { load(); }, [load]);

  const addLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(setMsg, () => adminCreateLocation({ name: locForm.name.trim(), address: locForm.address.trim() || undefined, isDefault: locForm.isDefault }), 'Location added')) { setLocForm(blankLoc); await load(); }
    setBusy(false);
  };

  const addItem = () => {
    const productid = Number(t.productid), quantity = Number(t.quantity);
    if (!Number.isInteger(productid) || productid < 1 || !Number.isInteger(quantity) || quantity < 1) { setMsg({ kind: 'error', text: 'Enter a product id and a whole quantity' }); return; }
    setItems(list => {
      const existing = list.find(x => x.productid === productid);
      return existing ? list.map(x => x.productid === productid ? { ...x, quantity: x.quantity + quantity } : x) : [...list, { productid, quantity }];
    });
    setT({ ...t, productid: '', quantity: '1' });
    setMsg(null);
  };

  const createTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) { setMsg({ kind: 'error', text: 'Add at least one product to the transfer' }); return; }
    if (!t.fromLocationId || !t.toLocationId) { setMsg({ kind: 'error', text: 'Choose the from and to locations' }); return; }
    if (t.fromLocationId === t.toLocationId) { setMsg({ kind: 'error', text: 'Choose two different locations for a transfer.' }); return; }
    setBusy(true);
    const ok = await run(setMsg, () => adminCreateTransfer({ fromLocationId: Number(t.fromLocationId), toLocationId: Number(t.toLocationId), note: t.note.trim() || undefined, items }), 'Transfer created');
    if (ok) { setT(blankTransfer); setItems([]); await load(); }
    setBusy(false);
  };

  const levelOf = (p: any, locationid: number) => (p.levels ?? []).find((x: any) => x.locationid === locationid)?.stock;
  // When filtering to one location the server only returns that location's levels; show that column alone
  // rather than a grid of other locations that would misleadingly read as zero.
  const columns = loc ? locs.filter(l => String(l.locationid) === loc) : locs;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Inventory</h1>
          <p className="mt-1 text-sm text-gray-600">Stock by location, plus transfers between them. The product total is the sum of its locations.</p>
        </div>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="Locations">
        <form onSubmit={addLocation} className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-gray-700">Name<input required maxLength={80} className={`${inputCls} mt-1 w-full`} value={locForm.name} onChange={e => setLocForm({ ...locForm, name: e.target.value })} placeholder="Warehouse" /></label>
          <label className="text-sm text-gray-700 sm:col-span-2">Address<input maxLength={255} className={`${inputCls} mt-1 w-full`} value={locForm.address} onChange={e => setLocForm({ ...locForm, address: e.target.value })} placeholder="Optional" /></label>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={locForm.isDefault} onChange={e => setLocForm({ ...locForm, isDefault: e.target.checked })} /> Default</label>
          <div className="sm:col-span-4"><Button disabled={busy}>Add location</Button></div>
        </form>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Location</th><th>Units</th><th>Products</th><th>Status</th><th /></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {locs.map(l => (
              <tr key={l.locationid}>
                <td className="py-2">{l.name}{l.is_default && <span className="ml-2 rounded-full bg-primary-100 px-2 py-0.5 text-xs text-primary-700">Default</span>}{l.address && <span className="block text-xs text-gray-500">{l.address}</span>}</td>
                <td>{l.units}</td><td>{l.products}</td>
                <td><Badge value={l.active ? 'Confirmed' : 'Cancelled'} /></td>
                <td className="space-x-2 whitespace-nowrap text-right">
                  {!l.is_default && <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateLocation(l.locationid, { isDefault: true }), `${l.name} is now the default`)) load(); }}>Make default</Button>}
                  <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateLocation(l.locationid, { active: !l.active }), `${l.name} ${l.active ? 'hidden' : 'shown'}`)) load(); }}>{l.active ? 'Hide' : 'Show'}</Button>
                  {!l.is_default && <Button variant="danger" onClick={async () => { if (confirm(`Delete ${l.name}? Its stock must be zero.`) && await run(setMsg, () => adminDeleteLocation(l.locationid), 'Location deleted')) load(); }}>Delete</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </Card>

      <Card title="Stock by location">
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setQuery(q); }}>
          <input aria-label="Search inventory" className={`${inputCls} w-64`} placeholder="Product title or SKU" value={q} onChange={e => setQ(e.target.value)} />
          <select aria-label="Location filter" className={inputCls} value={loc} onChange={e => setLoc(e.target.value)}>
            <option value="">All locations</option>{locs.map(l => <option key={l.locationid} value={l.locationid}>{l.name}</option>)}
          </select>
          <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
        </form>
        {!inv ? <Empty>Loading&hellip;</Empty> : inv.products.length === 0 ? <Empty>No products match.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2">Product</th><th>Total</th>{columns.map(l => <th key={l.locationid}>{l.name}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100">
              {inv.products.map((p: any) => (
                <tr key={p.productid}>
                  <td className="py-2"><span className="font-medium">{p.title}</span>{p.sku && <span className="block text-xs text-gray-500">{p.sku}</span>}</td>
                  <td className="font-medium">{p.stock}</td>
                  {columns.map(l => (
                    <td key={l.locationid} className="py-1">
                      <input type="number" min={0} max={1000000} aria-label={`${p.title} at ${l.name}`} key={`${p.productid}-${l.locationid}-${levelOf(p, l.locationid)}`}
                        defaultValue={levelOf(p, l.locationid) ?? 0} className={`${inputCls} w-24`}
                        onBlur={async e => {
                          const before = levelOf(p, l.locationid) ?? 0;
                          const v = Number(e.target.value);
                          if (!Number.isInteger(v) || v < 0 || v === before) { e.target.value = String(before); return; }
                          const ok = await run(setMsg, () => adminSetInventoryLevel(p.productid, l.locationid, v), 'Stock saved');
                          if (!ok) e.target.value = String(before);
                        }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>

      <Card title="Transfers">
        <form onSubmit={createTransfer} className="grid gap-3 sm:grid-cols-6">
          <label className="text-sm text-gray-700">From
            <select required className={`${inputCls} mt-1 w-full`} value={t.fromLocationId} onChange={e => setT({ ...t, fromLocationId: e.target.value })}>
              <option value="">Choose…</option>{locs.map(l => <option key={l.locationid} value={l.locationid}>{l.name}</option>)}
            </select></label>
          <label className="text-sm text-gray-700">To
            <select required className={`${inputCls} mt-1 w-full`} value={t.toLocationId} onChange={e => setT({ ...t, toLocationId: e.target.value })}>
              <option value="">Choose…</option>{locs.map(l => <option key={l.locationid} value={l.locationid}>{l.name}</option>)}
            </select></label>
          <label className="text-sm text-gray-700">Product ID<input type="number" min={1} className={`${inputCls} mt-1 w-full`} value={t.productid} onChange={e => setT({ ...t, productid: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Quantity<input type="number" min={1} className={`${inputCls} mt-1 w-full`} value={t.quantity} onChange={e => setT({ ...t, quantity: e.target.value })} /></label>
          <div className="flex items-end"><Button type="button" variant="ghost" onClick={addItem}>Add item</Button></div>
          <label className="text-sm text-gray-700 sm:col-span-2">Note<input maxLength={500} className={`${inputCls} mt-1 w-full`} value={t.note} onChange={e => setT({ ...t, note: e.target.value })} placeholder="Optional" /></label>
          <div className="flex items-end sm:col-span-4"><Button disabled={busy}>Create transfer</Button></div>
        </form>
        {items.length > 0 && <p className="mt-2 text-sm text-gray-600">Items: {items.map(i => `#${i.productid} × ${i.quantity}`).join(', ')} <button type="button" className="ml-2 text-primary-700 underline" onClick={() => setItems([])}>Clear</button></p>}
        <div className="mt-4 space-y-2">
          {transfers.length === 0 ? <Empty>No transfers yet.</Empty> : transfers.map(tr => (
            <div key={tr.transferid} className="rounded-md border border-gray-200 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{tr.from_name} → {tr.to_name} <Badge value={tr.status} /></span>
                <span className="text-xs text-gray-500">#{tr.transferid}</span>
              </div>
              <p className="mt-1 text-xs text-gray-500">{tr.items.map((i: any) => `${i.quantity}× ${i.title}`).join(', ')}</p>
              {['draft', 'ready', 'in_transit'].includes(tr.status) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {tr.status === 'draft' && <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetTransferStatus(tr.transferid, 'ready'), 'Marked ready')) load(); }}>Mark ready</Button>}
                  {tr.status !== 'in_transit' && <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetTransferStatus(tr.transferid, 'in_transit'), 'Marked in transit')) load(); }}>In transit</Button>}
                  <Button onClick={async () => { if (confirm('Complete this transfer and move the stock?') && await run(setMsg, () => adminSetTransferStatus(tr.transferid, 'completed'), 'Transfer completed')) load(); }}>Complete</Button>
                  <Button variant="ghost" onClick={async () => { if (confirm('Cancel this transfer?') && await run(setMsg, () => adminSetTransferStatus(tr.transferid, 'cancelled'), 'Transfer cancelled')) load(); }}>Cancel</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
