"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCreateOnboardingStep, adminDeleteOnboardingStep, adminOnboardingSteps, adminUpdateOnboardingStep } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

type FieldType = 'text' | 'textarea' | 'select' | 'checkbox' | 'file';
type Field = { key: string; label: string; type: FieldType; required?: boolean; options?: string[] };
const blank = { title: '', required: true, active: true, sortOrder: '0', fields: [] as Field[] };

export default function Onboarding() {
  const [steps, setSteps] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<any>(null);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminOnboardingSteps();
    if (r.status === 200) setSteps(r.data.steps); else setMsg({ kind: 'error', text: r.error ?? 'Could not load steps' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { title: f.title.trim(), required: f.required, active: f.active, sortOrder: Number(f.sortOrder) || 0, fields: f.fields };
    const ok = editing
      ? await run(setMsg, () => adminUpdateOnboardingStep(editing.stepid, body), 'Step saved')
      : await run(setMsg, () => adminCreateOnboardingStep(body), 'Step added');
    if (ok) { setF(blank); setEditing(null); await load(); }
    setBusy(false);
  };

  const edit = (s: any) => {
    setEditing(s);
    setF({ title: s.title, required: s.required, active: s.active, sortOrder: String(s.sort_order ?? 0), fields: Array.isArray(s.fields) ? s.fields : [] });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const setField = (i: number, patch: Partial<Field>) => setF(list => ({ ...list, fields: list.fields.map((x, j) => j === i ? { ...x, ...patch } : x) }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Seller onboarding</h1>
        <p className="mt-1 text-sm text-gray-600">The extra questions in the seller application form. Required answers block the application.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <Card title={editing ? `Edit “${editing.title}”` : 'New step'}>
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm text-gray-700 sm:col-span-1">Title<input required maxLength={120} className={`${inputCls} mt-1 w-full`} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
            <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.required} onChange={e => setF({ ...f, required: e.target.checked })} /> Step is required</label>
            <label className="flex items-end gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Show to sellers</label>
            <label className="text-sm text-gray-700">Order<input type="number" min={0} max={1000} step={1} className={`${inputCls} mt-1 w-24`} value={f.sortOrder} onChange={e => setF({ ...f, sortOrder: e.target.value })} /></label>
          </div>
          <div className="space-y-2">
            {f.fields.map((field, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-md border border-gray-200 p-2">
                <label className="text-xs text-gray-600">Key<input required maxLength={40} pattern="[a-z0-9_]{1,40}" className={`${inputCls} mt-1 block w-32`} value={field.key} onChange={e => setField(i, { key: e.target.value })} placeholder="tax_id" /></label>
                <label className="text-xs text-gray-600">Label<input required maxLength={120} className={`${inputCls} mt-1 block w-44`} value={field.label} onChange={e => setField(i, { label: e.target.value })} /></label>
                <label className="text-xs text-gray-600">Type
                  <select className={`${inputCls} mt-1 block`} value={field.type} onChange={e => setField(i, { type: e.target.value as FieldType })}>
                    {['text', 'textarea', 'select', 'checkbox', 'file'].map(t => <option key={t} value={t}>{t}</option>)}
                  </select></label>
                {field.type === 'select' && <label className="text-xs text-gray-600">Options (comma separated)<input className={`${inputCls} mt-1 block w-56`} value={(field.options ?? []).join(', ')} onChange={e => setField(i, { options: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} /></label>}
                <label className="flex items-center gap-1 pb-2 text-xs text-gray-700"><input type="checkbox" checked={field.required !== false} onChange={e => setField(i, { required: e.target.checked })} /> Required</label>
                <Button type="button" variant="ghost" onClick={() => setF(list => ({ ...list, fields: list.fields.filter((_, j) => j !== i) }))}>Remove</Button>
              </div>
            ))}
          </div>
          {preview && (
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Seller preview</p>
              <h3 className="text-sm font-medium text-gray-900">{f.title || 'Untitled step'}{f.required ? ' *' : ''}</h3>
              <div className="mt-3 space-y-3">
                {f.fields.length === 0 && <p className="text-xs text-gray-500">No fields yet.</p>}
                {f.fields.map((field, i) => (
                  <div key={i}>
                    {field.type === 'checkbox'
                      ? <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" disabled /> {field.label || 'Untitled field'}{field.required !== false && f.required ? ' *' : ''}</label>
                      : <label className="block text-sm text-gray-700">{field.label || 'Untitled field'}{field.required !== false && f.required ? ' *' : ''}
                          {field.type === 'textarea' ? <textarea disabled rows={2} className={`${inputCls} mt-1 w-full`} />
                            : field.type === 'select' ? <select disabled className={`${inputCls} mt-1 w-full`}><option>Choose…</option>{(field.options ?? []).map(o => <option key={o}>{o}</option>)}</select>
                            : field.type === 'file' ? <input type="file" disabled className={`${inputCls} mt-1 w-full`} />
                            : <input disabled className={`${inputCls} mt-1 w-full`} />}
                        </label>}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setF({ ...f, fields: [...f.fields, { key: '', label: '', type: 'text', required: true }] })}>Add field</Button>
            <Button type="button" variant="ghost" onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</Button>
            <Button disabled={busy}>{editing ? 'Save step' : 'Add step'}</Button>
            {editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}
          </div>
        </form>
      </Card>

      <Card title="Steps">
        {!steps ? <Empty>Loading&hellip;</Empty> : steps.length === 0 ? <Empty>No custom questions yet. Sellers see the standard application form.</Empty> : (
          <ul className="space-y-2">
            {steps.map(s => (
              <li key={s.stepid} className="rounded-md border border-gray-200 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{s.title}</span> <Badge value={s.active ? 'Confirmed' : 'Cancelled'} /> {s.required && <span className="text-xs text-gray-500">required</span>}
                    <p className="mt-1 text-xs text-gray-500">{(s.fields ?? []).map((x: Field) => `${x.label} (${x.type})`).join(', ') || 'No fields'}</p>
                  </div>
                  <div className="space-x-2">
                    <Button variant="ghost" onClick={() => edit(s)}>Edit</Button>
                    <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminUpdateOnboardingStep(s.stepid, { active: !s.active }), s.active ? 'Step hidden' : 'Step shown')) load(); }}>{s.active ? 'Hide' : 'Show'}</Button>
                    <Button variant="danger" onClick={async () => { if (confirm(`Delete “${s.title}”?`) && await run(setMsg, () => adminDeleteOnboardingStep(s.stepid), 'Step deleted')) load(); }}>Delete</Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
