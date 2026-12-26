"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { adminAi, adminAiGenerate, adminCategories, adminCreateProduct, adminVariantPresets } from '@/app/api/admin';
import { Button, Card, Notice, inputCls } from '@/components/Admin/ui';
import ProductRules, { NO_RULES, rulesBody, type Rules } from '@/components/Admin/ProductRules';
import ImageUpload from '@/components/Admin/ImageUpload';

type Img = { link: string; alt: string };
type Color = { name: string; class: string; stock?: number | null };
type Size = { name: string; inStock: boolean; stock?: number | null };
/** Stock for one colour + size pairing, keyed `colourIndex:sizeIndex`. Blank means not counted separately. */
type Combos = Record<string, string>;
/** Drops the combination boxes of a removed colour (axis 0) or size (axis 1) and moves the later ones up. */
const shift = (c: Combos, axis: 0 | 1, removed: number): Combos => Object.fromEntries(Object.entries(c).flatMap(([k, v]) => {
  const parts = k.split(':').map(Number);
  if (parts[axis] === removed) return [];
  if (parts[axis] > removed) parts[axis] -= 1;
  return [[parts.join(':'), v]];
}));
const parseCount = (v: string, decimal = false): number | null | undefined => { const t = v.trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) && n >= 0 && (decimal || Number.isInteger(n)) ? n : undefined; };

const blank = { title: '', description: '', categoryID: '', price: '', discount: '', stock: '', tags: '', isNew: true };
const COLOR_PRESETS: Record<string, string> = { Black: 'bg-black', White: 'bg-white', Red: 'bg-red-500', Blue: 'bg-blue-500', Green: 'bg-green-500', Yellow: 'bg-yellow-400', Gray: 'bg-gray-500' };

export default function NewProduct() {
  const [f, setF] = useState(blank);
  const [rules, setRules] = useState<Rules>(NO_RULES);
  const [images, setImages] = useState<Img[]>([{ link: '', alt: '' }]);
  const [colors, setColors] = useState<Color[]>([]);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [combos, setCombos] = useState<Combos>({});
  const [comboPrices, setComboPrices] = useState<Combos>({});
  const [specs, setSpecs] = useState<{ group: string; label: string; value: string }[]>([]);
  const [categories, setCategories] = useState<{ categoryid: number; name: string; maincategory: string }[]>([]);
  const [presets, setPresets] = useState<{ kind: string; name: string; value: string | null }[]>([]);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // "Write with AI" only works once the store has an AI key; until then the button says why it is off.
  const [aiReady, setAiReady] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [created, setCreated] = useState<number | null>(null);

  useEffect(() => {
    adminCategories().then(r => { if (r.status === 200) setCategories(r.data.categories); else setMsg({ kind: 'error', text: 'Could not load categories. Reload the page and try again.' }); });
    adminVariantPresets().then(r => r.status === 200 && setPresets(r.data.presets));
    adminAi().then(r => setAiReady(r.status === 200 && !!r.data?.configured));
  }, []);

  const grouped = categories.reduce<Record<string, typeof categories>>((acc, c) => { (acc[c.maincategory ?? 'Other'] ??= []).push(c); return acc; }, {});
  const savings = Number(f.price) > Number(f.discount) && f.discount !== '' ? Math.round((1 - Number(f.discount) / Number(f.price)) * 100) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const keys = [...new Set([...Object.keys(combos), ...Object.keys(comboPrices)])];
    // A malformed stock/price box must be an error, not a silently dropped variant row.
    for (const k of keys) {
      const [color, size] = k.split(':').map(Number);
      if (color >= colors.length || size >= sizes.length) continue;
      if (parseCount(combos[k] ?? '') === undefined || parseCount(comboPrices[k] ?? '', true) === undefined) {
        setMsg({ kind: 'error', text: 'Each colour/size stock must be a whole number and each price a number, or leave them blank.' });
        return;
      }
    }
    if (specs.some(s => (s.group.trim() || s.label.trim() || s.value.trim()) && (!s.label.trim() || !s.value.trim()))) {
      setMsg({ kind: 'error', text: 'Every specification row needs both a label and a value (or remove the half-filled row).' });
      return;
    }
    setBusy(true);
    const variants = keys.flatMap(k => {
      const [color, size] = k.split(':').map(Number);
      const stock = parseCount(combos[k] ?? '');
      const price = parseCount(comboPrices[k] ?? '', true);
      if (color >= colors.length || size >= sizes.length) return [];
      return typeof stock === 'number' || typeof price === 'number' ? [{ color, size, ...(typeof stock === 'number' ? { stock } : {}), ...(typeof price === 'number' ? { price } : {}) }] : [];
    });
    const r = await adminCreateProduct({
      title: f.title, description: f.description, categoryID: Number(f.categoryID), price: Number(f.price), discount: Number(f.discount),
      stock: Number(f.stock), tags: f.tags || undefined, isNew: f.isNew, ...rulesBody(rules, true), images, colors, sizes, variants,
      specs: specs.filter(s => s.label.trim() && s.value.trim()),
    });
    if (r.status === 201) { setCreated(r.data.productid); setMsg({ kind: 'ok', text: `Product #${r.data.productid} created.` }); setF(blank); setRules(NO_RULES); setImages([{ link: '', alt: '' }]); setColors([]); setSizes([]); setCombos({}); setComboPrices({}); setSpecs([]); }
    else setMsg({ kind: 'error', text: r.error ?? r.data?.errors?.[0]?.msg ?? 'Could not create the product. Check the fields and try again.' });
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Add product</h1>
      <p className="text-xs text-gray-500">Fields marked * are required.</p>
      {msg && <Notice kind={msg.kind}>{msg.text} {created && msg.kind === 'ok' && <><Link className="underline" href={`/product/${created}`}>View in store</Link> <Link className="underline" href={`/admin/products/${created}`}>Edit stock, cost &amp; specs</Link></>}</Notice>}

      <Card title="Basics">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700 sm:col-span-2">Title *<input required minLength={2} maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
          <label className="text-sm text-gray-700 sm:col-span-2">
            <span className="flex items-center justify-between">Description *
              <button type="button" disabled={!aiReady || aiBusy || f.title.trim().length < 3} title={!aiReady ? 'Add an AI key to the server to turn this on' : f.title.trim().length < 3 ? 'Enter a title first' : undefined}
                onClick={async () => {
                  setAiBusy(true); setMsg(null);
                  const cat = categories.find(c => String(c.categoryid) === f.categoryID)?.name;
                  const r = await adminAiGenerate(`Product: ${f.title.trim()}${cat ? `\nCategory: ${cat}` : ''}${f.tags ? `\nTags: ${f.tags}` : ''}\nWrite a short, honest product description for the store page.`, 'product description');
                  if (r.status === 200) setF(cur => ({ ...cur, description: r.data.text })); else setMsg({ kind: 'error', text: r.error ?? 'Could not write a description' });
                  setAiBusy(false);
                }}
                className="rounded-md border border-gray-300 px-2 py-0.5 text-xs font-medium text-primary-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50">{aiBusy ? 'Writing…' : 'Write with AI'}</button>
            </span>
            <textarea required rows={4} maxLength={10000} className={`${inputCls} mt-1 w-full`} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Category *
            <select required className={`${inputCls} mt-1 w-full`} value={f.categoryID} onChange={e => setF({ ...f, categoryID: e.target.value })}>
              <option value="">Choose&hellip;</option>
              {Object.entries(grouped).map(([main, list]) => <optgroup key={main} label={main}>{list.map(c => <option key={c.categoryid} value={c.categoryid}>{c.name}</option>)}</optgroup>)}
            </select></label>
          <label className="text-sm text-gray-700">Tags (comma separated)<input maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.tags} onChange={e => setF({ ...f, tags: e.target.value })} /></label>
        </div>
      </Card>

      <Card title="Brand, returns & tax">
        <ProductRules value={rules} onChange={setRules} showTax={true} />
      </Card>

      <Card title="Price & stock">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-gray-700">List price ($) *<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Selling price ($) *<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.discount} onChange={e => setF({ ...f, discount: e.target.value })} />
            <span className="mt-1 block text-xs text-gray-500">{savings ? `${savings}% off the list price` : 'What customers pay'}</span></label>
          <label className="text-sm text-gray-700">Units in stock *<input required type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={f.stock} onChange={e => setF({ ...f, stock: e.target.value })} /></label>
        </div>
        {Number(f.discount) > Number(f.price) && f.price !== '' && <p className="mt-2 text-xs text-amber-700">The selling price is higher than the list price.</p>}
      </Card>

      <Card title="Images" action={<Button type="button" variant="ghost" disabled={images.length >= 10} onClick={() => setImages([...images, { link: '', alt: '' }])}>Add image</Button>}>
        <p className="mb-2 text-xs text-gray-500">The first image is the main one. Use full https:// links.</p>
        <div className="space-y-2">
          {images.map((im, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              {im.link && <img src={im.link} alt="" className="h-9 w-9 rounded border object-cover" />}
              <ImageUpload onUploaded={url => setImages(list => list.map((x, j) => j === i ? { ...x, link: url } : x))} />
              <input required type="text" aria-label={`Image ${i + 1} link`} placeholder="Image link (https://…)" maxLength={255} className={`${inputCls} min-w-0 flex-1`} value={im.link} onChange={e => { const link = e.target.value; setImages(list => list.map((x, j) => j === i ? { ...x, link } : x)); }} />
              <input required aria-label={`Image ${i + 1} description`} placeholder="Describe the image" maxLength={200} className={`${inputCls} w-56`} value={im.alt} onChange={e => { const alt = e.target.value; setImages(list => list.map((x, j) => j === i ? { ...x, alt } : x)); }} />
              {images.length > 1 && <Button type="button" variant="ghost" onClick={() => setImages(list => list.filter((_, j) => j !== i))}>Remove</Button>}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Specifications (optional)">
        <p className="mb-3 text-sm text-gray-600">Shown in the product page&rsquo;s Specifications tab. Group related rows (for example Display, Camera); rows with the same group appear together.</p>
        <div className="space-y-2">
          {specs.length === 0 && <p className="text-sm text-gray-500">No specifications yet.</p>}
          {specs.map((s, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <input aria-label={`Group for row ${i + 1}`} placeholder="Group (optional)" maxLength={80} className={`${inputCls} w-40`} value={s.group} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, group: e.target.value } : x))} />
              <input aria-label={`Label for row ${i + 1}`} placeholder="Label (e.g. Battery)" maxLength={120} className={`${inputCls} w-48`} value={s.label} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
              <input aria-label={`Value for row ${i + 1}`} placeholder="Value (e.g. 5000 mAh)" maxLength={1000} className={`${inputCls} min-w-0 flex-1`} value={s.value} onChange={e => setSpecs(list => list.map((x, j) => j === i ? { ...x, value: e.target.value } : x))} />
              <Button type="button" variant="ghost" onClick={() => setSpecs(list => list.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
        </div>
        <div className="mt-3"><Button type="button" variant="ghost" onClick={() => setSpecs(list => [...list, { group: '', label: '', value: '' }])}>Add specification</Button></div>
      </Card>

      <Card title="Colours (optional)" action={<Button type="button" variant="ghost" onClick={() => setColors([...colors, { name: 'Black', class: COLOR_PRESETS.Black }])}>Add colour</Button>}>
        <div className="space-y-2">
          {colors.length === 0 && <p className="text-sm text-gray-500">No colour options.</p>}
          {colors.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className={`inline-block h-5 w-5 rounded-full border ${c.class}`} aria-hidden />
              <input required aria-label={`Colour ${i + 1} name`} className={`${inputCls} w-40`} value={c.name} onChange={e => setColors(colors.map((x, j) => j === i ? { ...x, name: e.target.value, class: COLOR_PRESETS[e.target.value] ?? x.class } : x))} list="color-names" />
              <input required aria-label={`Colour ${i + 1} CSS class`} className={`${inputCls} w-48`} value={c.class} onChange={e => setColors(colors.map((x, j) => j === i ? { ...x, class: e.target.value } : x))} />
              <input type="number" min={0} max={1000000} aria-label={`Colour ${i + 1} stock`} placeholder="stock (optional)" className={`${inputCls} w-36`} value={c.stock ?? ''} onChange={e => setColors(colors.map((x, j) => j === i ? { ...x, stock: e.target.value === '' ? null : Number(e.target.value) } : x))} />
              <Button type="button" variant="ghost" onClick={() => { setColors(colors.filter((_, j) => j !== i)); setCombos(shift(combos, 0, i)); setComboPrices(shift(comboPrices, 0, i)); }}>Remove</Button>
            </div>
          ))}
          <datalist id="color-names">
            {Object.keys(COLOR_PRESETS).map(n => <option key={n} value={n} />)}
            {presets.filter(p => p.kind === 'color').map(p => <option key={`p-${p.name}`} value={p.name} />)}
          </datalist>
        </div>
      </Card>

      <Card title="Sizes (optional)" action={<Button type="button" variant="ghost" onClick={() => setSizes([...sizes, { name: '', inStock: true }])}>Add size</Button>}>
        <div className="space-y-2">
          {sizes.length === 0 && <p className="text-sm text-gray-500">One size / no size options.</p>}
          <datalist id="size-names">{presets.filter(p => p.kind === 'size').map(p => <option key={`s-${p.name}`} value={p.name} />)}</datalist>
          {sizes.map((sz, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input required maxLength={10} list="size-names" aria-label={`Size ${i + 1} name`} placeholder="S, M, 42&hellip;" className={`${inputCls} w-28`} value={sz.name} onChange={e => setSizes(sizes.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <label className="flex items-center gap-1 text-sm text-gray-700"><input type="checkbox" checked={sz.inStock} onChange={e => setSizes(sizes.map((x, j) => j === i ? { ...x, inStock: e.target.checked } : x))} /> Available</label>
              <input type="number" min={0} max={1000000} aria-label={`Size ${i + 1} stock`} placeholder="stock (optional)" className={`${inputCls} w-36`} value={sz.stock ?? ''} onChange={e => setSizes(sizes.map((x, j) => j === i ? { ...x, stock: e.target.value === '' ? null : Number(e.target.value) } : x))} />
              <Button type="button" variant="ghost" onClick={() => { setSizes(sizes.filter((_, j) => j !== i)); setCombos(shift(combos, 1, i)); setComboPrices(shift(comboPrices, 1, i)); }}>Remove</Button>
            </div>
          ))}
        </div>
      </Card>

      {colors.length > 0 && sizes.length > 0 && (
        <Card title="Stock and price by colour and size (optional)">
          <p className="mb-3 text-sm text-gray-600">Give a pairing its own stock count and/or selling price (for example size XL costs more). Leave a box empty to use the product's own price and stock.</p>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead><tr><th className="pr-4">&nbsp;</th>{sizes.map((sz, j) => <th key={j} className="px-2 pb-2 text-left font-medium text-gray-700">{sz.name || `Size ${j + 1}`}</th>)}</tr></thead>
              <tbody>
                {colors.map((c, i) => (
                  <tr key={i}>
                    <th scope="row" className="pr-4 text-left font-medium text-gray-700">{c.name || `Colour ${i + 1}`}</th>
                    {sizes.map((sz, j) => (
                      <td key={j} className="px-2 py-1"><div className="flex gap-1">
                        <input type="number" min={0} max={1000000} placeholder="stock" aria-label={`Stock for ${c.name || `colour ${i + 1}`}, size ${sz.name || j + 1}`} className={`${inputCls} w-20`} value={combos[`${i}:${j}`] ?? ''} onChange={e => setCombos({ ...combos, [`${i}:${j}`]: e.target.value })} />
                        <input type="number" min={0} step="0.01" placeholder="price" aria-label={`Price for ${c.name || `colour ${i + 1}`}, size ${sz.name || j + 1}`} className={`${inputCls} w-24`} value={comboPrices[`${i}:${j}`] ?? ''} onChange={e => setComboPrices({ ...comboPrices, [`${i}:${j}`]: e.target.value })} />
                      </div></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.isNew} onChange={e => setF({ ...f, isNew: e.target.checked })} /> Mark as new arrival</label>
      <div className="sticky bottom-0 -mx-4 border-t border-gray-200 bg-gray-50/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <Button disabled={busy}>{busy ? 'Creating…' : 'Create product'}</Button>
      </div>
    </form>
  );
}
