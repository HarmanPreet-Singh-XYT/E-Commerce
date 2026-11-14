"use client"
import { useCallback, useEffect, useState } from 'react';
import { sellerAddStaff, sellerDeleteStaff, sellerTeam, sellerTeamActivity, sellerUpdateStaff } from '@/app/api/seller';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

const SECTIONS = ['orders', 'products', 'returns', 'messages', 'coupons', 'reports', 'earnings', 'profile'] as const;
type Perms = Record<string, boolean>;
const defaults = (): Perms => ({ orders: true, returns: true, messages: true });

function MemberEditor({ m, onSaved, setMsg }: { m: any; onSaved: () => void; setMsg: (x: { kind: 'error' | 'ok'; text: string } | null) => void }) {
  const [position, setPosition] = useState(m.position ?? '');
  const [permissions, setPermissions] = useState<Perms>({ ...defaults(), ...(m.permissions ?? {}) });
  const [active, setActive] = useState(m.active !== false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3 rounded-md bg-gray-50 p-3 text-sm">
      <label className="text-xs text-gray-600">Position<input className={`${inputCls} mt-1 block w-40`} maxLength={60} value={position} onChange={e => setPosition(e.target.value)} /></label>
      <div className="flex flex-wrap gap-3">
        {SECTIONS.map(s => <label key={s} className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={permissions[s] === true} onChange={e => setPermissions({ ...permissions, [s]: e.target.checked })} /> {s}</label>)}
      </div>
      <label className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active</label>
      <Button disabled={busy} onClick={async () => { setBusy(true); if (await run(setMsg, () => sellerUpdateStaff(m.staffid, { position: position.trim() || null, permissions, active }), 'Team member saved')) onSaved(); setBusy(false); }}>Save</Button>
    </div>
  );
}

export default function SellerTeam() {
  const [data, setData] = useState<any>(null);
  const [f, setF] = useState({ email: '', position: '' });
  const [permissions, setPermissions] = useState<Perms>(defaults());
  const [editing, setEditing] = useState<number | null>(null);
  const [activity, setActivity] = useState<{ staffid: number; rows: any[] } | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await sellerTeam();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load your team' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => sellerAddStaff({ email: f.email.trim(), position: f.position.trim() || undefined, permissions }), 'Team member added');
    if (ok) { setF({ email: '', position: '' }); setPermissions(defaults()); await load(); }
    setBusy(false);
  };

  const limit = data?.plan?.staffLimit ?? null;
  const used = data?.usage?.staff ?? 0;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Team</h1>
        <p className="mt-1 text-sm text-gray-600">Give a customer account access to your shop. They sign in with their own account and only see the sections you tick.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title={`Members${limit !== null ? ` (${used} / ${limit})` : ''}`}>
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-gray-700">Customer email<input required type="email" maxLength={128} className={`${inputCls} mt-1 block w-64`} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="They must already have an account" /></label>
          <label className="text-sm text-gray-700">Position<input maxLength={60} className={`${inputCls} mt-1 block w-40`} value={f.position} onChange={e => setF({ ...f, position: e.target.value })} placeholder="Warehouse" /></label>
          <div className="flex flex-wrap gap-3 pb-2">
            {SECTIONS.map(s => <label key={s} className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={permissions[s] === true} onChange={e => setPermissions({ ...permissions, [s]: e.target.checked })} /> {s}</label>)}
          </div>
          <Button disabled={busy || (limit !== null && used >= limit)}>Add member</Button>
        </form>
        {limit !== null && used >= limit && <p className="mt-2 text-xs text-amber-700">Your plan&rsquo;s team limit is reached. Upgrade your plan to add more people.</p>}
      </Card>
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : data.staff.length === 0 ? <Empty>Nobody else works in your shop yet.</Empty> : (
          <ul className="divide-y divide-gray-100">
            {data.staff.map((m: any) => (
              <li key={m.staffid} className="py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{m.username}</span> <span className="text-xs text-gray-500">{m.email}</span> {m.active === false ? <Badge value="Cancelled" /> : <Badge value="Confirmed" />}
                    <p className="mt-1 text-xs text-gray-500">{m.position ? `${m.position} · ` : ''}{SECTIONS.filter(s => m.permissions?.[s] === true).join(', ') || 'no sections'} · joined {when(m.createdat)} · {m.last_seen_at ? `last active ${when(m.last_seen_at)}` : 'never signed in'}</p>
                  </div>
                  <div className="space-x-2">
                    <Button variant="ghost" onClick={async () => {
                      if (activity?.staffid === m.staffid) { setActivity(null); return; }
                      const r = await sellerTeamActivity(m.staffid);
                      if (r.status === 200) setActivity({ staffid: m.staffid, rows: r.data.activity });
                      else setMsg({ kind: 'error', text: r.error ?? 'Could not load activity' });
                    }}>{activity?.staffid === m.staffid ? 'Hide activity' : 'Activity'}</Button>
                    <Button variant="ghost" onClick={() => setEditing(editing === m.staffid ? null : m.staffid)}>{editing === m.staffid ? 'Close' : 'Edit'}</Button>
                    <Button variant="danger" onClick={async () => { if (confirm(`Remove ${m.username} from your team?`) && await run(setMsg, () => sellerDeleteStaff(m.staffid), 'Team member removed')) load(); }}>Remove</Button>
                  </div>
                </div>
                {editing === m.staffid && <MemberEditor m={m} onSaved={load} setMsg={setMsg} />}
                {activity && activity.staffid === m.staffid && (
                  <div className="mt-2 rounded-md border border-gray-200 bg-white p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Recent changes</p>
                    {activity.rows.length === 0
                      ? <p className="mt-1 text-xs text-gray-500">No changes recorded yet.</p>
                      : <ul className="mt-1 space-y-1">{activity.rows.map((a: any) => <li key={a.activityid} className="text-xs text-gray-700"><span className="font-medium">{a.action}</span> <span className="text-gray-500">{a.detail}</span> · {when(a.createdat)}</li>)}</ul>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
