"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminMarkNotifications, adminNotifications, adminSetNotification } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, run, when } from '@/components/Admin/ui';

const CHANNELS = ['email', 'sms', 'in_app'] as const;

export default function AdminNotifications() {
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await adminNotifications();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load notifications' });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Notifications</h1><p className="mt-1 text-sm text-gray-600">Choose which order events send email, SMS or a staff in-app notice. Missing rows default to on.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!data ? <Empty>Loading&hellip;</Empty> : <>
        {!data.smsConfigured && <Notice kind="ok">SMS is not configured. Add <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code> and <code>TWILIO_FROM</code> to enable it; the switches are saved either way.</Notice>}
        <Card title="Event matrix">
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Event</th>{CHANNELS.map(c => <th key={c} className="pr-6 capitalize">{c.replace('_', '-')}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100">{Array.from(new Set(data.settings.map((s: any) => s.event))).map((event: any) => (
              <tr key={event}><td className="py-2 pr-4 font-mono text-xs">{event}</td>{CHANNELS.map(c => {
                const s = data.settings.find((x: any) => x.event === event && x.channel === c);
                return <td key={c} className="pr-6"><input aria-label={`${event} ${c}`} type="checkbox" checked={s?.enabled ?? true} onChange={async e => { if (await run(setMsg, () => adminSetNotification(event, c, e.target.checked), `${event} ${c} ${e.target.checked ? 'on' : 'off'}`)) load(); }} /></td>;
              })}</tr>
            ))}</tbody></table></div>
        </Card>
        <Card title="Staff in-app notices" action={<Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminMarkNotifications(), 'Notices marked read')) load(); }}>Mark all read</Button>}>
          {data.notices.length === 0 ? <Empty>No notices yet.</Empty> : <ul className="divide-y divide-gray-100 text-sm">{data.notices.map((n: any) => (
            <li key={n.notificationid} className="flex flex-wrap items-center justify-between gap-2 py-2"><div><span className="font-medium">{n.title}</span>{n.body ? <span className="ml-2 text-gray-600">{n.body}</span> : null}<span className="ml-2 text-xs text-gray-500">{when(n.createdat)}</span></div><div className="flex items-center gap-2">{n.read_at ? <Badge value="Confirmed" /> : <Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminMarkNotifications(n.notificationid), 'Notice read')) load(); }}>Mark read</Button>}{n.link ? <a className="text-primary-700 underline" href={n.link}>Open</a> : null}</div></li>
          ))}</ul>}
        </Card>
      </>}
    </div>
  );
}
