"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAddStaff, adminDeleteStaff, adminStaffList, adminUpdateStaff } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

const SECTIONS = ['orders', 'customers', 'returns', 'messages', 'reviews'] as const;
type Perms = Record<string, boolean>;
const allPerms = (): Perms => Object.fromEntries(SECTIONS.map(s => [s, true]));

function StaffEditor({ member, onSaved, setMsg }: { member: any; onSaved: () => void; setMsg: (m: { kind: 'error' | 'ok'; text: string } | null) => void }) {
  const [department, setDepartment] = useState(member.department ?? '');
  const [permissions, setPermissions] = useState<Perms>({ ...allPerms(), ...(member.permissions ?? {}) });
  const [posAccess, setPosAccess] = useState(!!member.pos_access);
  const [active, setActive] = useState(member.active !== false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3 rounded-md bg-gray-50 p-3 text-sm">
      <label className="text-xs text-gray-600">Department<input list="departments" className={`${inputCls} mt-1 block w-40`} maxLength={60} value={department} onChange={e => setDepartment(e.target.value)} /></label>
      <div className="flex flex-wrap gap-3">
        {SECTIONS.map(s => (
          <label key={s} className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={permissions[s] !== false} onChange={e => setPermissions({ ...permissions, [s]: e.target.checked })} /> {s}</label>
        ))}
      </div>
      <label className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={posAccess} onChange={e => setPosAccess(e.target.checked)} /> POS access</label>
      <label className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active</label>
      <Button disabled={busy} onClick={async () => {
        setBusy(true);
        if (await run(setMsg, () => adminUpdateStaff(member.userid, { department: department.trim() || null, permissions, posAccess, active }), 'Staff member saved')) onSaved();
        setBusy(false);
      }}>Save</Button>
    </div>
  );
}

export default function Staff() {
  const [staff, setStaff] = useState<any[] | null>(null);
  const [f, setF] = useState({ email: '', department: '', posAccess: false });
  const [permissions, setPermissions] = useState<Perms>(allPerms());
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminStaffList();
    if (r.status === 200) setStaff(r.data.staff); else setMsg({ kind: 'error', text: r.error ?? 'Could not load staff' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(setMsg, () => adminAddStaff({ email: f.email.trim(), department: f.department.trim() || undefined, permissions, posAccess: f.posAccess }), 'Staff member added');
    if (ok) { setF({ email: '', department: '', posAccess: false }); setPermissions(allPerms()); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Team</h1>
        <p className="mt-1 text-sm text-gray-600">Support accounts can handle the sections you allow. They cannot see money, catalogue, content, sellers or settings.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <datalist id="departments">
        {['Support', 'Sales', 'Warehouse', 'Finance', 'Marketing'].map(d => <option key={d} value={d} />)}
      </datalist>

      <Card title="Add a staff member">
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-gray-700">Customer email<input required type="email" maxLength={128} className={`${inputCls} mt-1 block w-64`} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="They must already have an account" /></label>
          <label className="text-sm text-gray-700">Department<input list="departments" maxLength={60} className={`${inputCls} mt-1 block w-40`} value={f.department} onChange={e => setF({ ...f, department: e.target.value })} /></label>
          <div className="flex flex-wrap gap-3 pb-2">
            {SECTIONS.map(s => <label key={s} className="flex items-center gap-1 text-xs text-gray-700"><input type="checkbox" checked={permissions[s] !== false} onChange={e => setPermissions({ ...permissions, [s]: e.target.checked })} /> {s}</label>)}
          </div>
          <label className="flex items-center gap-1 pb-2 text-xs text-gray-700"><input type="checkbox" checked={f.posAccess} onChange={e => setF({ ...f, posAccess: e.target.checked })} /> POS access</label>
          <Button disabled={busy}>Add to team</Button>
        </form>
      </Card>

      <Card>
        {!staff ? <Empty>Loading&hellip;</Empty> : staff.length === 0 ? <Empty>No staff yet.</Empty> : (
          <ul className="divide-y divide-gray-100">
            {staff.map(m => (
              <li key={m.userid} className="py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{m.username}</span> <span className="text-xs text-gray-500">{m.email}</span> {m.role === 'admin' ? <Badge value="Confirmed" /> : m.active === false ? <Badge value="Cancelled" /> : <Badge value="Requested" />}
                    <p className="mt-1 text-xs text-gray-500">{m.role === 'admin' ? 'Administrator' : `${m.department ?? 'Support'} · ${Object.entries(m.permissions ?? {}).filter(([, v]) => v === false).map(([k]) => `no ${k}`).join(', ') || 'all sections'}${m.pos_access ? ' · POS' : ''}`} · joined {when(m.createdat)}</p>
                  </div>
                  {m.role !== 'admin' && (
                    <div className="space-x-2">
                      <Button variant="ghost" onClick={() => setEditing(editing === m.userid ? null : m.userid)}>{editing === m.userid ? 'Close' : 'Edit'}</Button>
                      <Button variant="danger" onClick={async () => { if (confirm(`Remove ${m.username} from the team? Their account stays, but they lose admin access.`) && await run(setMsg, () => adminDeleteStaff(m.userid), 'Staff member removed')) load(); }}>Remove</Button>
                    </div>
                  )}
                </div>
                {editing === m.userid && <StaffEditor member={m} onSaved={load} setMsg={setMsg} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
