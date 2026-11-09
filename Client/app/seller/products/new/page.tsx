"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { adminCategories, adminCreateProduct } from '@/app/api/sellerCatalog';
import { Button, Card, Notice, inputCls } from '@/components/Admin/ui';
import ImageUpload from '@/components/Admin/ImageUpload';

type Img = { link: string; alt: string };
type Color = { name: string; class: string };
type Size = { name: string; inStock: boolean };

const blank = { title: '', description: '', categoryID: '', price: '', discount: '', stock: '', tags: '', isNew: true };
const COLOR_PRESETS: Record<string, string> = { Black: 'bg-black', White: 'bg-white', Red: 'bg-red-500', Blue: 'bg-blue-500', Green: 'bg-green-500', Yellow: 'bg-yellow-400', Gray: 'bg-gray-500' };

export default function NewProduct() {
  const [f, setF] = useState(blank);
  const [images, setImages] = useState<Img[]>([{ link: '', alt: '' }]);
  const [colors, setColors] = useState<Color[]>([]);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [categories, setCategories] = useState<{ categoryid: number; name: string; maincategory: string }[]>([]);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<number | null>(null);

  useEffect(() => { adminCategories().then(r => r.status === 200 && setCategories(r.data.categories)); }, []);

  const grouped = categories.reduce<Record<string, typeof categories>>((acc, c) => { (acc[c.maincategory ?? 'Other'] ??= []).push(c); return acc; }, {});
  const savings = Number(f.price) > Number(f.discount) && f.discount !== '' ? Math.round((1 - Number(f.discount) / Number(f.price)) * 100) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await adminCreateProduct({
      title: f.title, description: f.description, categoryID: Number(f.categoryID), price: Number(f.price), discount: Number(f.discount),
      stock: Number(f.stock), tags: f.tags || undefined, isNew: f.isNew, images, colors, sizes,
    });
    if (r.status === 201) { setCreated(r.data.productid); setMsg({ kind: 'ok', text: `Product #${r.data.productid} created.` }); setF(blank); setImages([{ link: '', alt: '' }]); setColors([]); setSizes([]); }
    else setMsg({ kind: 'error', text: r.error ?? r.data?.errors?.[0]?.msg ?? 'Could not create the product. Check the fields and try again.' });
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Add product</h1>
      {msg && <Notice kind={msg.kind}>{msg.text} {created && msg.kind === 'ok' && <Link className="underline" href={`/product/${created}`}>View in store</Link>}</Notice>}

      <Card title="Basics">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700 sm:col-span-2">Title<input required minLength={2} maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
          <label className="text-sm text-gray-700 sm:col-span-2">Description<textarea required rows={4} maxLength={10000} className={`${inputCls} mt-1 w-full`} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Category
            <select required className={`${inputCls} mt-1 w-full`} value={f.categoryID} onChange={e => setF({ ...f, categoryID: e.target.value })}>
              <option value="">Choose&hellip;</option>
              {Object.entries(grouped).map(([main, list]) => <optgroup key={main} label={main}>{list.map(c => <option key={c.categoryid} value={c.categoryid}>{c.name}</option>)}</optgroup>)}
            </select></label>
          <label className="text-sm text-gray-700">Tags (comma separated)<input maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.tags} onChange={e => setF({ ...f, tags: e.target.value })} /></label>
        </div>
      </Card>

      <Card title="Price & stock">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-gray-700">List price ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Selling price ($)<input required type="number" min="0" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.discount} onChange={e => setF({ ...f, discount: e.target.value })} />
            <span className="mt-1 block text-xs text-gray-500">{savings ? `${savings}% off the list price` : 'What customers pay'}</span></label>
          <label className="text-sm text-gray-700">Units in stock<input required type="number" min="0" step="1" className={`${inputCls} mt-1 w-full`} value={f.stock} onChange={e => setF({ ...f, stock: e.target.value })} /></label>
        </div>
        {Number(f.discount) > Number(f.price) && f.price !== '' && <p className="mt-2 text-xs text-amber-700">The selling price is higher than the list price.</p>}
      </Card>

      <Card title="Images" action={<Button type="button" variant="ghost" disabled={images.length >= 10} onClick={() => setImages([...images, { link: '', alt: '' }])}>Add image</Button>}>
        <p className="mb-2 text-xs text-gray-500">The first image is the main one. Use full https:// links.</p>
        <div className="space-y-2">
          {images.map((im, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              {im.link && <img src={im.link} alt="" className="h-9 w-9 rounded border object-cover" />}
              <ImageUpload onUploaded={url => setImages(images.map((x, j) => j === i ? { ...x, link: url } : x))} />
              <input required type="text" aria-label={`Image ${i + 1} link`} placeholder="Image link (https://…)" maxLength={255} className={`${inputCls} min-w-0 flex-1`} value={im.link} onChange={e => setImages(images.map((x, j) => j === i ? { ...x, link: e.target.value } : x))} />
              <input required aria-label={`Image ${i + 1} description`} placeholder="Describe the image" maxLength={200} className={`${inputCls} w-56`} value={im.alt} onChange={e => setImages(images.map((x, j) => j === i ? { ...x, alt: e.target.value } : x))} />
              {images.length > 1 && <Button type="button" variant="ghost" onClick={() => setImages(images.filter((_, j) => j !== i))}>Remove</Button>}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Colours (optional)" action={<Button type="button" variant="ghost" onClick={() => setColors([...colors, { name: 'Black', class: COLOR_PRESETS.Black }])}>Add colour</Button>}>
        <div className="space-y-2">
          {colors.length === 0 && <p className="text-sm text-gray-500">No colour options.</p>}
          {colors.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className={`inline-block h-5 w-5 rounded-full border ${c.class}`} aria-hidden />
              <input required aria-label={`Colour ${i + 1} name`} className={`${inputCls} w-40`} value={c.name} onChange={e => setColors(colors.map((x, j) => j === i ? { ...x, name: e.target.value, class: COLOR_PRESETS[e.target.value] ?? x.class } : x))} list="color-names" />
              <input required aria-label={`Colour ${i + 1} CSS class`} className={`${inputCls} w-48`} value={c.class} onChange={e => setColors(colors.map((x, j) => j === i ? { ...x, class: e.target.value } : x))} />
              <Button type="button" variant="ghost" onClick={() => setColors(colors.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          <datalist id="color-names">{Object.keys(COLOR_PRESETS).map(n => <option key={n} value={n} />)}</datalist>
        </div>
      </Card>

      <Card title="Sizes (optional)" action={<Button type="button" variant="ghost" onClick={() => setSizes([...sizes, { name: '', inStock: true }])}>Add size</Button>}>
        <div className="space-y-2">
          {sizes.length === 0 && <p className="text-sm text-gray-500">One size / no size options.</p>}
          {sizes.map((sz, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input required maxLength={10} aria-label={`Size ${i + 1} name`} placeholder="S, M, 42&hellip;" className={`${inputCls} w-28`} value={sz.name} onChange={e => setSizes(sizes.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <label className="flex items-center gap-1 text-sm text-gray-700"><input type="checkbox" checked={sz.inStock} onChange={e => setSizes(sizes.map((x, j) => j === i ? { ...x, inStock: e.target.checked } : x))} /> Available</label>
              <Button type="button" variant="ghost" onClick={() => setSizes(sizes.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
        </div>
      </Card>

      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={f.isNew} onChange={e => setF({ ...f, isNew: e.target.checked })} /> Mark as new arrival</label>
      <Button disabled={busy}>{busy ? 'Creating…' : 'Create product'}</Button>
    </form>
  );
}
