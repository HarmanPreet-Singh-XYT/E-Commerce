"use client"
import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, Notice, inputCls } from '@/components/Admin/ui';

const TEMPLATE = 'title,description,category,price,selling_price,stock,image_link,image_alt,tags\nBlue mug,"Holds 300 ml, dishwasher safe",Home,12.50,9.99,30,https://example.com/mug.jpg,A blue mug,"mug,kitchen"\n';

export default function ImportProducts({ importFn, back, backLabel }: { importFn: (csv: string) => Promise<any>; back: string; backLabel: string }) {
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'error' | 'ok'; text: string; rows?: { row: number; error: string }[] } | null>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 1_000_000) { setResult({ kind: 'error', text: 'That file is over 1 MB. Split it into smaller files.' }); return; }
    setCsv(await f.text()); setResult(null);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setResult(null);
    const r = await importFn(csv);
    if (r.status === 201) { setResult({ kind: 'ok', text: `${r.data.imported} product${r.data.imported === 1 ? '' : 's'} added.` }); setCsv(''); }
    else setResult({ kind: 'error', text: r.data?.error ?? r.error ?? 'The import failed. Please check the file.', rows: r.data?.rows });
    setBusy(false);
  };
  return (
    <div className="max-w-3xl space-y-4">
      <div><Link href={back} className="text-sm text-primary-700 hover:underline">&larr; {backLabel}</Link><h1 className="mt-2 text-2xl font-semibold text-gray-900">Import products from CSV</h1></div>
      <Card>
        <p className="text-sm text-gray-700">Add up to 200 products at once. The first row must name the columns: <code>title, category, price, stock, image_link</code> are required; <code>description, selling_price, image_alt, tags</code> are optional. <code>category</code> is a category name or number. If any row has a problem, nothing is imported and you are told which rows to fix.</p>
        <a download="products-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} className="mt-2 inline-block text-sm text-primary-700 underline">Download a template</a>
      </Card>
      <form onSubmit={submit} className="space-y-3">
        {result && <Notice kind={result.kind}>{result.text}</Notice>}
        {result?.rows && <ul className="list-disc space-y-1 pl-6 text-sm text-red-700">{result.rows.map((x, i) => <li key={i}>Row {x.row}: {x.error}</li>)}</ul>}
        <label className="block text-sm text-gray-700">CSV file<input type="file" accept=".csv,text/csv" className="mt-1 block text-sm" onChange={e => pick(e.target.files?.[0])} /></label>
        <label className="block text-sm text-gray-700">Or paste the CSV<textarea rows={10} className={`${inputCls} mt-1 w-full font-mono text-xs`} value={csv} onChange={e => setCsv(e.target.value)} /></label>
        <Button disabled={busy || !csv.trim()}>{busy ? 'Importing…' : 'Import products'}</Button>
      </form>
    </div>
  );
}
