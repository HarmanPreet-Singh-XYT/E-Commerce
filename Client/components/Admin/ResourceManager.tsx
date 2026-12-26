"use client"
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Notice, inputCls, run } from './ui';
import ImageUpload from './ImageUpload';

export interface Field {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'number' | 'url' | 'email' | 'datetime' | 'checkbox' | 'image';
  required?: boolean;
  placeholder?: string;
  help?: string;
  wide?: boolean;
  step?: string;
  /** Set on a field that cannot change after the row exists (e.g. a deal's product). */
  fixedOnEdit?: boolean;
}
type Result = { status: number; data?: any; error?: string };

/** A list + create/edit form for one simple kind of record, so each content type is a few lines of config. */
export default function ResourceManager({ title, intro, noun, idKey, fields, columns, load, pick, create, update, remove, toggle }: {
  title: string; intro?: string; noun: string; idKey: string; fields: Field[];
  columns: { label: string; render: (row: any) => React.ReactNode }[];
  load: () => Promise<Result>; pick: (data: any) => any[];
  create: (body: Record<string, unknown>) => Promise<Result>;
  update: (id: number, body: Record<string, unknown>) => Promise<Result>;
  remove?: (id: number) => Promise<Result>;
  /** A one-click on/off switch for a boolean column, shown next to Edit. */
  toggle?: { key: string; onLabel: string; offLabel: string };
}) {
  const blank = Object.fromEntries(fields.map(f => [f.key, f.type === 'checkbox' ? 'true' : '']));
  const [rows, setRows] = useState<any[] | null>(null);
  const [f, setF] = useState<Record<string, string>>(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const r = await load();
    if (r.status === 200) setRows(pick(r.data)); else { setRows([]); setMsg({ kind: 'error', text: r.error ?? `Could not load ${noun}s` }); }
  }, [load, pick, noun]);
  useEffect(() => { refresh(); }, [refresh]);

  const body = () => Object.fromEntries(fields.map(fl => {
    const v = (f[fl.key] ?? '').trim();
    if (editing !== null && fl.fixedOnEdit) return [fl.key, undefined];
    if (fl.type === 'checkbox') return [fl.key, v === 'true'];
    if (fl.type === 'number') return [fl.key, v === '' ? undefined : Number(v)];
    if (fl.type === 'datetime') return [fl.key, v ? new Date(v).toISOString() : undefined];
    return [fl.key, v === '' && editing === null ? undefined : v];
  }).filter(([, v]) => v !== undefined));

  const startEdit = (row: any) => {
    setEditing(row[idKey]);
    setF(Object.fromEntries(fields.map(fl => {
      const v = row[fl.key];
      if (fl.type === 'checkbox') return [fl.key, v === false ? 'false' : 'true'];
      if (v === null || v === undefined) return [fl.key, ''];
      if (fl.type === 'datetime') { const d = new Date(v); return [fl.key, new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)]; }
      return [fl.key, String(v)];
    })));
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const cancel = () => { setEditing(null); setF(blank); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => (editing === null ? create(body()) : update(editing, body())), editing === null ? `${noun} added` : `${noun} saved`);
    if (ok) { cancel(); await refresh(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">{title}</h1>{intro && <p className="mt-1 text-sm text-gray-600">{intro}</p>}</div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title={editing === null ? `Add ${noun}` : `Edit ${noun} #${editing}`}>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          {fields.map(fl => (
            fl.type === 'checkbox' ? (
              <label key={fl.key} className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
                <input type="checkbox" checked={f[fl.key] === 'true'} onChange={e => setF({ ...f, [fl.key]: String(e.target.checked) })} /> {fl.label}
                {fl.help && <span className="text-xs text-gray-500">{fl.help}</span>}
              </label>
            ) :
            fl.type === 'image' ? (
              <div key={fl.key} className="text-sm text-gray-700 sm:col-span-2">
                <label htmlFor={`f-${fl.key}`}>{fl.label}{fl.required && <span aria-hidden="true"> *</span>}</label>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {f[fl.key] && <img src={f[fl.key]} alt="" className="h-10 w-16 rounded border object-cover" />}
                  <ImageUpload onUploaded={url => setF({ ...f, [fl.key]: url })} />
                  <input id={`f-${fl.key}`} required={fl.required} maxLength={255} className={`${inputCls} min-w-0 flex-1`} value={f[fl.key] ?? ''} placeholder="Image link (https://…)" onChange={e => setF({ ...f, [fl.key]: e.target.value })} />
                </div>
                {fl.help && <span className="text-xs text-gray-500">{fl.help}</span>}
              </div>
            ) :
            <label key={fl.key} className={`text-sm text-gray-700 ${fl.wide || fl.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
              {fl.label}{fl.required && <span aria-hidden="true"> *</span>}
              {fl.type === 'textarea'
                ? <textarea required={fl.required} rows={8} className={`${inputCls} mt-1 w-full`} value={f[fl.key] ?? ''} placeholder={fl.placeholder} onChange={e => setF({ ...f, [fl.key]: e.target.value })} />
                : <input required={fl.required} disabled={editing !== null && fl.fixedOnEdit} step={fl.step} type={fl.type === 'datetime' ? 'datetime-local' : fl.type ?? 'text'} className={`${inputCls} mt-1 w-full disabled:bg-gray-100`} value={f[fl.key] ?? ''} placeholder={fl.placeholder} onChange={e => setF({ ...f, [fl.key]: e.target.value })} />}
              {fl.help && <span className="text-xs text-gray-500">{fl.help}</span>}
            </label>
          ))}
          <div className="flex gap-2 sm:col-span-2"><Button disabled={busy}>{editing === null ? `Add ${noun}` : 'Save changes'}</Button>{editing !== null && <Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card>
        {!rows ? <Empty>Loading&hellip;</Empty> : rows.length === 0 ? <Empty>Nothing here yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr>{columns.map(c => <th key={c.label} className="py-2 pr-4">{c.label}</th>)}<th /></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(row => (
                <tr key={row[idKey]}>
                  {columns.map(c => <td key={c.label} className="py-2 pr-4 align-top">{c.render(row)}</td>)}
                  <td className="whitespace-nowrap text-right">
                    {toggle && <><Button variant="ghost" onClick={async () => { if (await run(setMsg, () => update(row[idKey], { [toggle.key]: !row[toggle.key] }), row[toggle.key] ? `${noun} hidden` : `${noun} shown`)) refresh(); }}>{row[toggle.key] ? toggle.offLabel : toggle.onLabel}</Button>{' '}</>}
                    <Button variant="ghost" onClick={() => startEdit(row)}>Edit</Button>{' '}
                    {remove && <Button variant="danger" onClick={async () => { if (confirm(`Delete this ${noun}? This cannot be undone.`) && await run(setMsg, () => remove(row[idKey]), `${noun} deleted`)) { if (editing === row[idKey]) cancel(); refresh(); } }}>Delete</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
