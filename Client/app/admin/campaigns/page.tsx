"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCampaigns, adminCreateCampaign, adminDeleteCampaign, adminUpdateCampaign } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

const blank = { title: '', body: '', link_url: '', image_url: '', placement: 'home_top', starts_at: '', ends_at: '', priority: '0', active: true };
/** ISO from the server -> value for a datetime-local input, in the admin's own timezone. */
const localInput = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const toIso = (v: string) => { if (!v) return undefined; const d = new Date(v); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); };

export default function AdminCampaigns() {
  const [items, setItems] = useState<any[] | null>(null);
  const [f, setF] = useState({ ...blank });
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminCampaigns();
    if (r.status === 200) setItems(r.data.campaigns); else setMsg({ kind: 'error', text: r.error ?? 'Could not load campaigns' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const edit = (c: any) => {
    setEditing(c.bannerid);
    setF({
      title: c.title, body: c.body ?? '', link_url: c.link_url ?? '', image_url: c.image_url ?? '', placement: c.placement,
      starts_at: localInput(c.starts_at), ends_at: localInput(c.ends_at),
      priority: String(c.priority ?? 0), active: c.active,
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = {
      title: f.title.trim(), body: f.body.trim() || undefined, link_url: f.link_url.trim() || undefined, image_url: f.image_url.trim() || undefined,
      placement: f.placement.trim() || 'home_top', starts_at: toIso(f.starts_at), ends_at: toIso(f.ends_at),
      priority: Number(f.priority) || 0, active: f.active,
    };
    const ok = editing ? await run(setMsg, () => adminUpdateCampaign(editing, body), 'Campaign saved') : await run(setMsg, () => adminCreateCampaign(body), 'Campaign created');
    if (ok) { setF({ ...blank }); setEditing(null); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Campaigns</h1>
        <p className="mt-1 text-sm text-gray-600">Scheduled banners for the home page. The highest priority currently active banner is shown; shoppers can dismiss it.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title={editing ? 'Edit campaign' : 'New campaign'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700 sm:col-span-2">Title<input required maxLength={120} className={`${inputCls} mt-1 w-full`} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
          <label className="text-sm text-gray-700 sm:col-span-2">Message<textarea rows={2} maxLength={500} className={`${inputCls} mt-1 w-full`} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Link<input maxLength={255} className={`${inputCls} mt-1 w-full`} placeholder="/deals" value={f.link_url} onChange={e => setF({ ...f, link_url: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Image link<input maxLength={255} className={`${inputCls} mt-1 w-full`} placeholder="https://… or /uploads/…" value={f.image_url} onChange={e => setF({ ...f, image_url: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Placement<input maxLength={40} className={`${inputCls} mt-1 w-full`} value={f.placement} onChange={e => setF({ ...f, placement: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Starts<input type="datetime-local" className={`${inputCls} mt-1 w-full`} value={f.starts_at} onChange={e => setF({ ...f, starts_at: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Ends<input type="datetime-local" className={`${inputCls} mt-1 w-full`} value={f.ends_at} onChange={e => setF({ ...f, ends_at: e.target.value })} /></label>
          <label className="text-sm text-gray-700">Priority<input type="number" min="-1000" max="1000" className={`${inputCls} mt-1 w-32`} value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} /></label>
          <label className="flex items-center gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Active</label>
          <div className="flex gap-2 sm:col-span-2"><Button disabled={busy}>{editing ? 'Save campaign' : 'Create campaign'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF({ ...blank }); }}>Cancel</Button>}</div>
        </form>
      </Card>
      <Card title="All campaigns">
        {!items ? <Empty>Loading&hellip;</Empty> : items.length === 0 ? <Empty>No campaigns yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Title</th><th className="pr-4">Placement</th><th className="pr-4">Window</th><th className="pr-4">Priority</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{items.map(c => (
              <tr key={c.bannerid}><td className="py-2 pr-4">{c.title}</td><td className="pr-4">{c.placement}</td><td className="pr-4 text-xs text-gray-500">{when(c.starts_at)} → {c.ends_at ? when(c.ends_at) : 'no end'}</td><td className="pr-4">{c.priority}</td><td className="pr-4"><Badge value={c.active ? 'Confirmed' : 'Cancelled'} /></td><td className="space-x-2 text-right"><Button variant="ghost" onClick={() => edit(c)}>Edit</Button><Button variant="danger" onClick={async () => { if (confirm(`Delete “${c.title}”?`) && await run(setMsg, () => adminDeleteCampaign(c.bannerid), 'Campaign deleted')) load(); }}>Delete</Button></td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
