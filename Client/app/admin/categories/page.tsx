"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminCategories, adminCreateCategory, adminDeleteCategory, adminRenameCategory } from '@/app/api/admin';
import { Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

type Cat = { categoryid: number; name: string; maincategory: string; products: number };

function Row({ c, reload, setMsg }: { c: Cat; reload: () => void; setMsg: (m: any) => void }) {
  const [name, setName] = useState(c.name);
  const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<any>, ok: string) => { setBusy(true); if (await run(setMsg, fn, ok)) reload(); setBusy(false); };
  return (
    <tr>
      <td className="py-2 pr-4"><input aria-label={`Name of ${c.name}`} maxLength={50} className={`${inputCls} w-56`} value={name} onChange={e => setName(e.target.value)} /></td>
      <td className="pr-4 text-gray-500">{c.products}</td>
      <td className="space-x-2 whitespace-nowrap">
        <Button variant="ghost" disabled={busy || name.trim() === c.name || name.trim().length < 2} onClick={() => go(() => adminRenameCategory(c.categoryid, { name: name.trim() }), `Renamed to ${name.trim()}`)}>Rename</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { if (confirm(`Delete the category "${c.name}"?`)) go(() => adminDeleteCategory(c.categoryid), `${c.name} deleted`); }}>Delete</Button>
      </td>
    </tr>
  );
}

export default function AdminCategories() {
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [name, setName] = useState('');
  const [main, setMain] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminCategories();
    if (r.status === 200) setCats(r.data.categories); else setMsg({ kind: 'error', text: r.error ?? 'Could not load categories' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const mains = [...new Set((cats ?? []).map(c => c.maincategory).filter(Boolean))];
  const grouped = mains.map(m => [m, (cats ?? []).filter(c => c.maincategory === m)] as const);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(setMsg, () => adminCreateCategory({ name: name.trim(), maincategory: main.trim() }), `Category ${name.trim()} created`)) { setName(''); await load(); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Categories</h1>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="New category">
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-gray-700">Name<input required minLength={2} maxLength={50} className={`${inputCls} mt-1 block w-56`} value={name} onChange={e => setName(e.target.value)} /></label>
          <label className="text-sm text-gray-700">Section
            <input required list="mains" maxLength={15} className={`${inputCls} mt-1 block w-44 uppercase`} value={main} onChange={e => setMain(e.target.value)} placeholder="FASHION" />
            <datalist id="mains">{mains.map(m => <option key={m} value={m} />)}</datalist></label>
          <Button disabled={busy}>Add category</Button>
        </form>
      </Card>
      {!cats ? <Empty>Loading&hellip;</Empty> : grouped.map(([m, list]) => (
        <Card key={m} title={m}>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Name</th><th className="pr-4">Products</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{list.map(c => <Row key={`${c.categoryid}-${c.name}`} c={c} reload={load} setMsg={setMsg} />)}</tbody>
          </table></div>
        </Card>
      ))}
    </div>
  );
}
