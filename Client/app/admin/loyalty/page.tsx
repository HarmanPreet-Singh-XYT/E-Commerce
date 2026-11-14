"use client"
import { useEffect, useState } from 'react';
import { adminLoyalty, adminSaveLoyalty } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run } from '@/components/Admin/ui';

const FIELDS: { key: string; label: string; help: string; step: string }[] = [
  { key: 'spend_per_point', label: 'Spend per point', help: 'Goods value that earns 1 point. 1 means $1 = 1 point.', step: '0.01' },
  { key: 'point_value', label: 'Value of one point', help: 'Discount one point gives when spent.', step: '0.0001' },
  { key: 'min_redeem', label: 'Minimum points to spend', help: 'Points below this stay in the account.', step: '1' },
  { key: 'expiry_days', label: 'Points expire after (days)', help: 'Earned points stop counting after this many days.', step: '1' },
  { key: 'silver_from', label: 'Silver from (lifetime points)', help: 'Lifetime earned points needed for Silver.', step: '1' },
  { key: 'gold_from', label: 'Gold from (lifetime points)', help: 'Must be at least the Silver threshold.', step: '1' },
  { key: 'platinum_from', label: 'Platinum from (lifetime points)', help: 'Must be at least the Gold threshold.', step: '1' },
];

export default function AdminLoyalty() {
  const [data, setData] = useState<any>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = (d: any) => {
    setData(d);
    setF(Object.fromEntries(FIELDS.map(x => [x.key, String(d.settings[x.key])])));
  };
  useEffect(() => { adminLoyalty().then(r => { if (r.status === 200) apply(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load loyalty settings' }); }); }, []);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Loyalty</h1>
        <p className="mt-1 text-sm text-gray-600">Points are earned on paid orders and spent automatically at checkout once the minimum is reached.</p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Card title="Programme settings">
        {!data ? <Empty>Loading&hellip;</Empty> : (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            if (await run(setMsg, async () => {
              const r = await adminSaveLoyalty(Object.fromEntries(FIELDS.map(x => [x.key, Number(f[x.key])])) as Record<string, number>);
              if (r.status === 200) apply({ ...data, settings: r.data.settings });
              return r;
            }, 'Loyalty settings saved')) { /* state already updated */ }
            setBusy(false);
          }}>
            {FIELDS.map(x => (
              <label key={x.key} className="text-sm text-gray-700">{x.label}<input required type="number" min="0" step={x.step} className={`${inputCls} mt-1 w-full`} value={f[x.key] ?? ''} onChange={e => setF({ ...f, [x.key]: e.target.value })} /><span className="mt-1 block text-xs text-gray-500">{x.help}</span></label>
            ))}
            <div className="sm:col-span-2"><Button disabled={busy}>Save settings</Button></div>
          </form>
        )}
      </Card>
      <Card title="Points balances">
        {!data ? <Empty>Loading&hellip;</Empty> : data.members.length === 0 ? <Empty>No points earned yet.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Customer</th><th className="pr-4">Balance</th><th className="pr-4">Lifetime</th><th>Tier</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.members.map((m: any) => (
              <tr key={m.userid}><td className="py-2 pr-4">{m.username}<div className="text-xs text-gray-500">{m.email}</div></td><td className="pr-4">{m.balance}</td><td className="pr-4">{m.lifetime}</td><td><Badge value={m.lifetime >= data.settings.platinum_from ? 'Confirmed' : m.lifetime >= data.settings.gold_from ? 'Confirmed' : m.lifetime >= data.settings.silver_from ? 'Confirmed' : 'Pending'} /> <span className="text-xs text-gray-500">{m.lifetime >= data.settings.platinum_from ? 'Platinum' : m.lifetime >= data.settings.gold_from ? 'Gold' : m.lifetime >= data.settings.silver_from ? 'Silver' : 'Member'}</span></td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
