"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCreateVariantPreset, adminDeleteVariantPreset, adminVariantPresets } from '@/app/api/admin';
import { Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const blank = { kind: 'color' as 'color' | 'size', name: '', value: '' };

export default function Variants() {
  const [presets, setPresets] = useState<any[] | null>(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminVariantPresets();
    if (r.status === 200) setPresets(r.data.presets); else setMsg({ kind: 'error', text: r.error ?? 'Could not load presets' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(setMsg, () => adminCreateVariantPreset({ kind: f.kind, name: f.name.trim(), value: f.value.trim() || undefined }), 'Preset added')) { setF({ ...blank, kind: f.kind }); await load(); }
    setBusy(false);
  };

  const group = (kind: string) => (presets ?? []).filter(p => p.kind === kind);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Variant presets</h1>
        <p className="mt-1 text-sm text-gray-600">Reusable colour and size names offered while adding a product, so the catalogue stays consistent.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Add a preset">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm text-gray-700">Kind
            <select className={`${inputCls} mt-1 w-full`} value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as 'color' | 'size' })}>
              <option value="color">Colour</option><option value="size">Size</option>
            </select></label>
          <label className="text-sm text-gray-700">Name<input required maxLength={50} className={`${inputCls} mt-1 w-full`} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder={f.kind === 'color' ? 'Midnight Blue' : 'XL'} /></label>
          <label className="text-sm text-gray-700">CSS class (colours only)<input maxLength={100} className={`${inputCls} mt-1 w-full`} value={f.value} onChange={e => setF({ ...f, value: e.target.value })} placeholder="bg-blue-900" /></label>
          <div className="flex items-end"><Button disabled={busy}>Add preset</Button></div>
        </form>
      </Card>
      {!presets ? <Empty>Loading&hellip;</Empty> : (
        <div className="grid gap-4 md:grid-cols-2">
          {(['color', 'size'] as const).map(kind => (
            <Card key={kind} title={kind === 'color' ? 'Colours' : 'Sizes'}>
              {group(kind).length === 0 ? <Empty>No {kind} presets yet.</Empty> : (
                <ul className="divide-y divide-gray-100 text-sm">
                  {group(kind).map(p => (
                    <li key={p.presetid} className="flex items-center justify-between gap-2 py-2">
                      <span className="flex items-center gap-2">
                        {kind === 'color' && p.value && <span className={`inline-block h-4 w-4 rounded-full border ${p.value}`} aria-hidden />}
                        {p.name}{kind === 'color' && p.value && <span className="text-xs text-gray-400">{p.value}</span>}
                      </span>
                      <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminDeleteVariantPreset(p.presetid), 'Preset removed')) load(); }}>Remove</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
