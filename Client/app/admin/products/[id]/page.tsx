"use client"
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  adminAddColor, adminAddImage, adminAddSize, adminCategories, adminDeleteColor, adminDeleteImage, adminDeleteSize, adminProduct, adminSaveDetails,
  adminList, adminDeleteProduct, adminUpdateImage, adminSetPrimaryImage, adminUpdateColor, adminUpdateProduct, adminUpdateSize, adminSetVariant, adminAdjustStock, adminArchiveProduct, adminSaveSpecs, adminSaveInventory,
} from '@/app/api/admin';
import { Badge, Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';
import ImageUpload from '@/components/Admin/ImageUpload';
import ProductRules, { NO_RULES, rulesBody, rulesOf, type Rules } from '@/components/Admin/ProductRules';

type Msg = { kind: 'error' | 'ok'; text: string } | null;

export default function EditProduct() {
  const { id } = useParams<{ id: string }>();
  const pid = Number(id);
  const [d, setD] = useState<any>(null);
  const [cats, setCats] = useState<any[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [f, setF] = useState({ title: '', description: '', tags: '', categoryID: '', price: '', discount: '', isNew: false, isSale: false, isDiscount: false, sellerID: '', delta: '' });
  const [sellers, setSellers] = useState<any[]>([]);
  const [rules, setRules] = useState<Rules>(NO_RULES);
  const [img, setImg] = useState({ link: '', alt: '' });
  const [color, setColor] = useState({ name: '', cls: '' });
  const [size, setSize] = useState({ name: '', inStock: true });
  const [specs, setSpecs] = useState<{ group: string; label: string; value: string }[]>([]);
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [inv, setInv] = useState({ sku: '', barcode: '', costPrice: '', weightGrams: '', lengthMm: '', widthMm: '', heightMm: '', countryOfOrigin: '', hsCode: '', customsDescription: '', trackInventory: true, allowBackorder: false, onlineStore: true, posChannel: true, preorderEnabled: false, preorderReleaseDate: '', preorderDepositPercent: '', priceOnRequest: false });

  const load = useCallback(async () => {
    const r = await adminProduct(pid);
    if (r.status !== 200) { setLoadError(r.status === 404 ? 'Product not found' : r.error ?? 'Could not load the product'); return; }
    setD(r.data);
    const p = r.data.product;
    setSpecs((r.data.specs ?? []).map((s: any) => ({ group: s.group_name ?? '', label: s.label, value: s.value })));
    const n = (v: any) => v === null || v === undefined ? '' : String(v);
    setInv({
      sku: p.sku ?? '', barcode: p.barcode ?? '', costPrice: n(p.cost_price), weightGrams: n(p.weight_grams),
      lengthMm: n(p.length_mm), widthMm: n(p.width_mm), heightMm: n(p.height_mm),
      countryOfOrigin: p.country_of_origin ?? '', hsCode: p.hs_code ?? '', customsDescription: p.customs_description ?? '',
      trackInventory: p.track_inventory !== false, allowBackorder: !!p.allow_backorder,
      onlineStore: p.online_store !== false, posChannel: p.pos_channel !== false,
      preorderEnabled: !!p.preorder_enabled, preorderReleaseDate: p.preorder_release_date ? String(p.preorder_release_date).slice(0, 10) : '',
      preorderDepositPercent: p.preorder_deposit_percent === null || p.preorder_deposit_percent === undefined ? '' : String(p.preorder_deposit_percent),
      priceOnRequest: !!p.price_on_request,
    });
    setRules(rulesOf(p));
    setF(x => ({ ...x, title: p.title, description: p.description ?? '', tags: p.tags ?? '', categoryID: String(p.categoryid ?? ''), price: String(p.price), discount: String(p.discount), isNew: !!p.isnew, isSale: !!p.issale, isDiscount: !!p.isdiscount, sellerID: p.seller_id ? String(p.seller_id) : '' }));
  }, [pid]);
  useEffect(() => { load(); adminCategories().then(r => r.status === 200 && setCats(r.data.categories)); adminList('sellers').then(r => r.status === 200 && setSellers(r.data.sellers)); }, [load]);

  const act = async (fn: () => Promise<any>, ok: string, after?: () => void) => {
    setBusy(true);
    if (await run(setMsg, fn, ok)) after?.();
    await load(); // always re-read, so a failed change snaps back to what is really saved
    setBusy(false);
  };

  if (loadError) return <div className="space-y-3"><Notice kind="error">{loadError}</Notice><Link className="text-sm text-primary-700" href="/admin/products">&larr; Products</Link></div>;
  if (!d) return <p className="text-sm text-gray-500">Loading&hellip;</p>;
  const p = d.product;
  const grouped = cats.reduce<Record<string, any[]>>((a, c) => { (a[c.maincategory ?? 'Other'] ??= []).push(c); return a; }, {});

  return (
    <div className="max-w-4xl space-y-4">
      <Link className="text-sm text-primary-700 hover:underline" href="/admin/products">&larr; Products</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Edit product #{p.productid}</h1>
        {p.archived_at && <Badge value="Cancelled" />}{p.archived_at && <span className="text-sm text-gray-500">Archived (hidden from the store)</span>}
        <Link className="text-sm text-primary-700 hover:underline" href={`/product/${p.productid}`}>View in store</Link>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title="Price & stock">
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-gray-700 sm:col-span-4">Title<input className={`${inputCls} mt-1 w-full`} maxLength={255} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
          <label className="text-sm text-gray-700">List price<input type="number" step="0.01" min="0" className={`${inputCls} mt-1 w-full`} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Selling price<input type="number" step="0.01" min="0" className={`${inputCls} mt-1 w-full`} value={f.discount} onChange={e => setF({ ...f, discount: e.target.value })} /></label>
          <div className="text-sm text-gray-700">In stock<div className="mt-1 py-1.5 font-medium">{p.stock}</div></div>
          <label className="text-sm text-gray-700">Adjust stock (+/-)<input type="number" step="1" className={`${inputCls} mt-1 w-full`} value={f.delta} onChange={e => setF({ ...f, delta: e.target.value })} /></label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => act(() => adminUpdateProduct(pid, { title: f.title, price: Number(f.price), discount: Number(f.discount) }), 'Price and title saved')}>Save price &amp; title</Button>
          <Button variant="ghost" disabled={busy || !f.delta || Number(f.delta) === 0} onClick={() => act(() => adminAdjustStock(pid, Number(f.delta)), 'Stock adjusted', () => setF(x => ({ ...x, delta: '' })))}>Apply stock change</Button>
          <Button variant="ghost" disabled={busy} onClick={() => { if (p.archived_at || confirm('Archive this product? It disappears from the store but keeps its order history.')) act(() => adminArchiveProduct(pid, !p.archived_at), p.archived_at ? 'Product restored' : 'Product archived'); }}>{p.archived_at ? 'Restore' : 'Archive'}</Button>
        </div>
      </Card>

      <Card title="Description & category">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700 sm:col-span-2">Description<textarea aria-label="Description" rows={5} maxLength={10000} className={`${inputCls} mt-1 w-full`} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Category
            <select className={`${inputCls} mt-1 w-full`} value={f.categoryID} onChange={e => setF({ ...f, categoryID: e.target.value })}>
              <option value="">(none)</option>
              {Object.entries(grouped).map(([main, list]) => <optgroup key={main} label={main}>{list.map((c: any) => <option key={c.categoryid} value={c.categoryid}>{c.name}</option>)}</optgroup>)}
            </select></label>
          <label className="text-sm text-gray-700">Tags<input className={`${inputCls} mt-1 w-full`} maxLength={255} value={f.tags} onChange={e => setF({ ...f, tags: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.isNew} onChange={e => setF({ ...f, isNew: e.target.checked })} /> New arrival</label>
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.isSale} onChange={e => setF({ ...f, isSale: e.target.checked })} /> On sale badge</label>
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.isDiscount} onChange={e => setF({ ...f, isDiscount: e.target.checked })} /> Show “% off” badge</label>
          <label className="text-sm text-gray-700">Seller<select className={`${inputCls} mt-1 w-full`} value={f.sellerID} onChange={e => setF({ ...f, sellerID: e.target.value })}><option value="">(none)</option>{sellers.map(x => <option key={x.seller_id} value={x.seller_id}>{x.company_name}</option>)}</select></label>
        </div>
        <div className="mt-4 border-t border-gray-100 pt-3"><h3 className="mb-2 text-sm font-medium text-gray-900">Brand, returns &amp; tax</h3><ProductRules value={rules} onChange={setRules} showTax={true} /></div>
        <div className="mt-3"><Button disabled={busy || !f.description.trim()} onClick={() => act(() => adminSaveDetails(pid, { ...rulesBody(rules, true), description: f.description, tags: f.tags, categoryID: f.categoryID ? Number(f.categoryID) : undefined, isNew: f.isNew, isSale: f.isSale, isDiscount: f.isDiscount, sellerID: f.sellerID ? Number(f.sellerID) : null }), 'Details saved')}>Save details</Button></div>
      </Card>

      <Card title="Delete product">
        <p className="text-sm text-gray-600">Deleting removes the product, its images, colours, sizes and reviews for good. It is only possible while nobody has ever ordered it; otherwise use Archive above.</p>
        <div className="mt-3"><Button variant="danger" disabled={busy} onClick={async () => { if (!confirm(`Permanently delete "${p.title}"? This cannot be undone.`)) return; setBusy(true); if (await run(setMsg, () => adminDeleteProduct(pid), 'Product deleted')) { window.location.href = '/admin/products'; return; } setBusy(false); }}>Delete product permanently</Button></div>
      </Card>

      <Card title="Inventory &amp; cost">
        <p className="mb-3 text-sm text-gray-600">Identifiers, what the item costs you, shipping data for customs, and where it is sold. Cost drives profit reporting; it is copied onto each order at the time of sale.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-gray-700">SKU<input maxLength={64} className={`${inputCls} mt-1 w-full`} value={inv.sku} onChange={e => setInv({ ...inv, sku: e.target.value })} placeholder="Unique code" /></label>
          <label className="text-sm text-gray-700">Barcode<input maxLength={64} className={`${inputCls} mt-1 w-full`} value={inv.barcode} onChange={e => setInv({ ...inv, barcode: e.target.value })} placeholder="EAN / UPC" /></label>
          <label className="text-sm text-gray-700">Cost per item<input type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={inv.costPrice} onChange={e => setInv({ ...inv, costPrice: e.target.value })} placeholder="What you pay" /></label>
          <label className="text-sm text-gray-700">Weight (g)<input type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={inv.weightGrams} onChange={e => setInv({ ...inv, weightGrams: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Length (mm)<input type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={inv.lengthMm} onChange={e => setInv({ ...inv, lengthMm: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Width (mm)<input type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={inv.widthMm} onChange={e => setInv({ ...inv, widthMm: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Height (mm)<input type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={inv.heightMm} onChange={e => setInv({ ...inv, heightMm: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Country of origin<input maxLength={56} className={`${inputCls} mt-1 w-full`} value={inv.countryOfOrigin} onChange={e => setInv({ ...inv, countryOfOrigin: e.target.value })} /></label>
          <label className="text-sm text-gray-700">HS code<input maxLength={20} className={`${inputCls} mt-1 w-full`} value={inv.hsCode} onChange={e => setInv({ ...inv, hsCode: e.target.value })} /></label>
          <label className="text-sm text-gray-700 sm:col-span-3">Customs description<input maxLength={500} className={`${inputCls} mt-1 w-full`} value={inv.customsDescription} onChange={e => setInv({ ...inv, customsDescription: e.target.value })} /></label>
        </div>
        <div className="mt-4 space-y-3 border-t border-gray-100 pt-3">
          <h3 className="text-sm font-medium text-gray-900">Pre-orders &amp; quoting</h3>
          <div className="flex flex-wrap gap-4 text-sm text-gray-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={inv.preorderEnabled} onChange={e => setInv({ ...inv, preorderEnabled: e.target.checked })} /> Allow pre-orders</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={inv.priceOnRequest} onChange={e => setInv({ ...inv, priceOnRequest: e.target.checked })} /> Price on request (quote)</label>
          </div>
          {inv.preorderEnabled && <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-gray-700">Release date<input type="date" className={`${inputCls} mt-1 w-full`} value={inv.preorderReleaseDate} onChange={e => setInv({ ...inv, preorderReleaseDate: e.target.value })} /></label>
            <label className="text-sm text-gray-700">Deposit %<input type="number" min={1} max={100} step={1} className={`${inputCls} mt-1 w-full`} value={inv.preorderDepositPercent} onChange={e => setInv({ ...inv, preorderDepositPercent: e.target.value })} placeholder="100 (pay in full)" /></label>
          </div>}
          <p className="text-xs text-gray-500">A deposit below 100% is paid by card now; the balance is collected on the release date. “Price on request” hides the price and shows a quote form.</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-gray-700">
          <label className="flex items-center gap-2"><input type="checkbox" checked={inv.trackInventory} onChange={e => setInv({ ...inv, trackInventory: e.target.checked })} /> Track quantity</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={inv.allowBackorder} onChange={e => setInv({ ...inv, allowBackorder: e.target.checked })} /> Continue selling when out of stock</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={inv.onlineStore} onChange={e => setInv({ ...inv, onlineStore: e.target.checked })} /> Sell online</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={inv.posChannel} onChange={e => setInv({ ...inv, posChannel: e.target.checked })} /> Sell at POS</label>
        </div>
        <div className="mt-3">
          <Button disabled={busy} onClick={() => act(() => adminSaveInventory(pid, {
            sku: inv.sku.trim() || null, barcode: inv.barcode.trim() || null,
            costPrice: inv.costPrice === '' ? null : Number(inv.costPrice),
            weightGrams: inv.weightGrams === '' ? null : Number(inv.weightGrams),
            lengthMm: inv.lengthMm === '' ? null : Number(inv.lengthMm),
            widthMm: inv.widthMm === '' ? null : Number(inv.widthMm),
            heightMm: inv.heightMm === '' ? null : Number(inv.heightMm),
            countryOfOrigin: inv.countryOfOrigin.trim() || null, hsCode: inv.hsCode.trim() || null,
            customsDescription: inv.customsDescription.trim() || null,
            trackInventory: inv.trackInventory, allowBackorder: inv.allowBackorder, onlineStore: inv.onlineStore, posChannel: inv.posChannel,
            preorderEnabled: inv.preorderEnabled, priceOnRequest: inv.priceOnRequest,
            preorderReleaseDate: inv.preorderReleaseDate || null,
            preorderDepositPercent: inv.preorderDepositPercent === '' ? null : Number(inv.preorderDepositPercent),
          }), 'Inventory and cost saved')}>Save inventory &amp; cost</Button>
          <a href={`/admin/products/${pid}/labels?count=12`} target="_blank" rel="noreferrer" className="ml-3 text-sm font-medium text-primary-700 hover:underline">Print 12 labels (PDF)</a>
        </div>
      </Card>

      <Card title="Specifications">
        <p className="mb-3 text-sm text-gray-600">Shown in the product page&rsquo;s <strong>Specifications</strong> tab. Group related rows (for example Display, Camera) to keep the table tidy; rows with the same group are shown together.</p>
        <div className="space-y-2">
          {specs.length === 0 && <p className="text-sm text-gray-500">No specifications yet.</p>}
          {specs.map((s, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <input aria-label={`Group for row ${i + 1}`} placeholder="Group (optional)" maxLength={80} className={`${inputCls} w-40`} value={s.group} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, group: e.target.value } : x))} />
              <input aria-label={`Label for row ${i + 1}`} placeholder="Label (e.g. Battery)" maxLength={120} className={`${inputCls} w-48`} value={s.label} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
              <input aria-label={`Value for row ${i + 1}`} placeholder="Value (e.g. 5000 mAh)" maxLength={1000} className={`${inputCls} min-w-0 flex-1`} value={s.value} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, value: e.target.value } : x))} />
              <Button variant="ghost" disabled={busy} onClick={() => setSpecs(list => list.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setSpecs(list => [...list, { group: '', label: '', value: '' }])}>Add row</Button>
          <Button disabled={busy} onClick={() => act(() => adminSaveSpecs(pid, specs.filter(s => s.label.trim() && s.value.trim())), 'Specifications saved')}>Save specifications</Button>
        </div>
      </Card>

      <Card title="Images">
        <ul className="grid gap-3 sm:grid-cols-3">
          {d.images.map((im: any) => (
            <li key={im.imageid} className="rounded-lg border border-gray-200 p-2 text-sm">
              <img src={im.imglink} alt={im.imgalt} className="h-32 w-full rounded object-cover bg-gray-50" />
              <form className="mt-1 flex gap-1" onSubmit={e => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('alt') ?? '').trim(); if (v && v !== im.imgalt) act(() => adminUpdateImage(im.imageid, v), 'Image description saved'); }}>
                <input name="alt" aria-label="Image description" defaultValue={im.imgalt} key={im.imgalt} maxLength={200} required className={`${inputCls} min-w-0 flex-1 text-xs`} />
                <Button variant="ghost" disabled={busy}>Save</Button>
              </form>
              <div className="mt-2 flex flex-wrap gap-2">
                {im.isprimary ? <Badge value="Confirmed" /> : <Button variant="ghost" disabled={busy} onClick={() => act(() => adminSetPrimaryImage(im.imageid), 'Main image changed')}>Make main</Button>}
                {im.isprimary && <span className="text-xs text-gray-500 self-center">Main image</span>}
                <Button variant="ghost" disabled={busy} onClick={() => { if (confirm('Remove this image?')) act(() => adminDeleteImage(im.imageid), 'Image removed'); }}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); act(() => adminAddImage(pid, img.link, img.alt), 'Image added', () => setImg({ link: '', alt: '' })); }}>
          {img.link && <img src={img.link} alt="" className="h-9 w-9 rounded border object-cover" />}
          <ImageUpload onUploaded={url => setImg({ ...img, link: url })} />
          <input required type="text" aria-label="New image link" placeholder="Image link (https://…)" maxLength={255} className={`${inputCls} min-w-0 flex-1`} value={img.link} onChange={e => setImg({ ...img, link: e.target.value })} />
          <input required aria-label="New image description" placeholder="Describe the image" maxLength={200} className={`${inputCls} w-56`} value={img.alt} onChange={e => setImg({ ...img, alt: e.target.value })} />
          <Button disabled={busy}>Add image</Button>
        </form>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Colours">
          <ul className="space-y-2">
            {d.colors.length === 0 && <li className="text-sm text-gray-500">No colour options.</li>}
            {d.colors.map((c: any) => (
              <li key={c.colorid} className="flex flex-wrap items-center gap-2 text-sm">
                <span className={`inline-block h-5 w-5 rounded-full border ${c.colorclass}`} aria-hidden />
                <span className="w-24 truncate">{c.colorname}</span>
                {(x => <label className="flex items-center gap-1 text-gray-700">Stock<input type="number" min={0} max={1000000} aria-label={`Colour stock for ${x.colorname}`} placeholder="not counted" key={`${x.colorid}-${x.stock}`} defaultValue={x.stock ?? ''} disabled={busy} className={`${inputCls} w-24`} onBlur={e => { const raw = e.target.value.trim(); const v = raw === '' ? null : Number(raw); if (v === (x.stock ?? null) || (v !== null && (!Number.isInteger(v) || v < 0))) { e.target.value = x.stock ?? ''; return; } act(() => adminUpdateColor(x.colorid, { stock: v }), 'Stock saved'); }} /></label>)(c)}
                <Button variant="ghost" disabled={busy} onClick={() => setRenaming({ id: c.colorid, name: c.colorname })}>Rename</Button>
                <Button variant="ghost" disabled={busy} onClick={() => { if (confirm(`Delete ${c.colorname}?`)) act(() => adminDeleteColor(c.colorid), 'Colour removed'); }}>Delete</Button>
                {renaming?.id === c.colorid && (
                  <form className="flex w-full flex-wrap gap-2" onSubmit={e => { e.preventDefault(); const name = renaming!.name.trim(); if (!name) return; act(() => adminUpdateColor(c.colorid, { name }), 'Colour renamed', () => setRenaming(null)); }}>
                    <input required aria-label={`New name for ${c.colorname}`} maxLength={50} className={`${inputCls} w-40`} value={renaming!.name} onChange={e => setRenaming({ id: c.colorid, name: e.target.value })} />
                    <Button disabled={busy || !renaming!.name.trim()}>Save name</Button>
                    <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); act(() => adminAddColor(pid, color.name, color.cls), 'Colour added', () => setColor({ name: '', cls: '' })); }}>
            <input required aria-label="New colour name" placeholder="Name" maxLength={50} className={`${inputCls} w-28`} value={color.name} onChange={e => setColor({ ...color, name: e.target.value })} />
            <input required aria-label="New colour CSS class" placeholder="bg-red-500" maxLength={100} className={`${inputCls} w-32`} value={color.cls} onChange={e => setColor({ ...color, cls: e.target.value })} />
            <Button disabled={busy}>Add</Button>
          </form>
        </Card>

        <Card title="Sizes">
          <ul className="space-y-2">
            {d.sizes.length === 0 && <li className="text-sm text-gray-500">One size / no size options.</li>}
            {d.sizes.map((s: any) => (
              <li key={s.sizeid} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-16 font-medium">{s.sizename}</span>
                <label className="flex items-center gap-1 text-gray-700"><input type="checkbox" checked={s.instock} disabled={busy} onChange={e => { const v = e.target.checked; setD((d0: any) => ({ ...d0, sizes: d0.sizes.map((x: any) => x.sizeid === s.sizeid ? { ...x, instock: v } : x) })); act(() => adminUpdateSize(s.sizeid, { inStock: v }), `${s.sizename} ${v ? 'available' : 'unavailable'}`); }} /> Available</label>
                {(x => <label className="flex items-center gap-1 text-gray-700">Stock<input type="number" min={0} max={1000000} aria-label={`Size stock for ${x.sizename}`} placeholder="not counted" key={`${x.sizeid}-${x.stock}`} defaultValue={x.stock ?? ''} disabled={busy} className={`${inputCls} w-24`} onBlur={e => { const raw = e.target.value.trim(); const v = raw === '' ? null : Number(raw); if (v === (x.stock ?? null) || (v !== null && (!Number.isInteger(v) || v < 0))) { e.target.value = x.stock ?? ''; return; } act(() => adminUpdateSize(x.sizeid, { stock: v }), 'Stock saved'); }} /></label>)(s)}
                <Button variant="ghost" disabled={busy} onClick={() => { if (confirm(`Delete size ${s.sizename}?`)) act(() => adminDeleteSize(s.sizeid), 'Size removed'); }}>Delete</Button>
              </li>
            ))}
          </ul>
          <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); act(() => adminAddSize(pid, size.name, size.inStock), 'Size added', () => setSize({ name: '', inStock: true })); }}>
            <input required aria-label="New size name" placeholder="S, M, 42&hellip;" maxLength={10} className={`${inputCls} w-24`} value={size.name} onChange={e => setSize({ ...size, name: e.target.value })} />
            <label className="flex items-center gap-1 text-sm text-gray-700"><input type="checkbox" checked={size.inStock} onChange={e => setSize({ ...size, inStock: e.target.checked })} /> Available</label>
            <Button disabled={busy}>Add</Button>
          </form>
        </Card>
      </div>
      {d.colors.length > 0 && d.sizes.length > 0 && (
        <Card title="Stock and price by colour and size">
          <p className="mb-3 text-sm text-gray-600">Count each pairing on its own (for example red in size M). Leave a box empty to count that pairing only through the product, colour and size stock above.</p>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead><tr><th className="pr-4 text-left font-medium text-gray-500">&nbsp;</th>{d.sizes.map((sz: any) => <th key={sz.sizeid} className="px-2 pb-2 text-left font-medium text-gray-700">{sz.sizename}</th>)}</tr></thead>
              <tbody>
                {d.colors.map((c: any) => (
                  <tr key={c.colorid}>
                    <th scope="row" className="pr-4 text-left font-medium text-gray-700">{c.colorname}</th>
                    {d.sizes.map((sz: any) => {
                      const found = (d.variants ?? []).find((v: any) => v.colorid === c.colorid && v.sizeid === sz.sizeid);
                      const cur = found?.stock ?? null;
                      const curPrice = found?.price ?? null;
                      const parse = (raw: string, whole: boolean): number | null | undefined => { const t = raw.trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) && n >= 0 && (!whole || Number.isInteger(n)) ? n : undefined; };
                      return (
                        <td key={sz.sizeid} className="px-2 py-1"><div className="flex gap-1">
                          <input type="number" min={0} max={1000000} placeholder="stock" aria-label={`Stock for ${c.colorname}, size ${sz.sizename}`} key={`s-${c.colorid}-${sz.sizeid}-${cur}`} defaultValue={cur ?? ''} disabled={busy} className={`${inputCls} w-20`}
                            onBlur={e => { const v = parse(e.target.value, true); if (v === undefined || v === cur) { e.target.value = cur ?? ''; return; } act(() => adminSetVariant(pid, c.colorid, sz.sizeid, { stock: v }), 'Stock saved'); }} />
                          <input type="number" min={0} step="0.01" placeholder="price" aria-label={`Price for ${c.colorname}, size ${sz.sizename}`} key={`p-${c.colorid}-${sz.sizeid}-${curPrice}`} defaultValue={curPrice ?? ''} disabled={busy} className={`${inputCls} w-24`}
                            onBlur={e => { const v = parse(e.target.value, false); const was = curPrice === null ? null : Number(curPrice); if (v === undefined || v === was) { e.target.value = curPrice ?? ''; return; } act(() => adminSetVariant(pid, c.colorid, sz.sizeid, { price: v }), 'Price saved'); }} />
                        </div></td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="text-xs text-gray-500">Leave Stock empty to use only the product's stock; fill it in to count that colour or size separately. Colours and sizes already in customers&rsquo; carts or past orders can&rsquo;t be deleted. Mark a size unavailable instead.</p>
    </div>
  );
}
