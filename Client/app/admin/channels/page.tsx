"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminChannels, adminReplyChannel, adminSetChannelHandled } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, inputCls, run, when } from '@/components/Admin/ui';

export default function AdminChannels() {
  const [data, setData] = useState<any>(null);
  const [filter, setFilter] = useState('');
  const [replies, setReplies] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await adminChannels(filter || undefined);
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load messages' });
  }, [filter]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold text-gray-900">Social inbox</h1><p className="mt-1 text-sm text-gray-600">Inbound messages from Telegram and Meta channels. Replies are sent from the channel’s own app until an outbound token is configured.</p></div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && !data.configured.telegram && !data.configured.meta && <Notice kind="ok">No channel webhook secrets are set. Add <code>TELEGRAM_WEBHOOK_SECRET</code> and/or <code>META_VERIFY_TOKEN</code> to the server environment to receive messages.</Notice>}
      <Card title="Messages" action={<select className={inputCls} value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter channel"><option value="">All channels</option>{['whatsapp', 'messenger', 'instagram', 'telegram'].map(c => <option key={c} value={c}>{c}</option>)}</select>}>
        {!data ? <Empty>Loading&hellip;</Empty> : data.messages.length === 0 ? <Empty><p className="font-medium text-gray-700">No inbound messages yet</p><p className="mt-1">Messages from connected social accounts (such as Telegram or Meta) land here once an integration is set up.</p></Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Channel</th><th className="pr-4">From</th><th className="pr-4">Message</th><th className="pr-4">When</th><th className="pr-4">Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.messages.map((m: any) => (
              <tr key={m.messageid}><td className="py-2 pr-4 capitalize">{m.channel}<div className="text-xs text-gray-500">{m.direction === 'out' ? 'store reply' : 'inbound'}</div></td><td className="pr-4">{m.sender_name || m.sender || '—'}<div className="text-xs text-gray-500">{m.sender ?? ''}</div></td><td className="max-w-md whitespace-pre-wrap pr-4">{m.body}{m.direction !== 'out' && <div className="mt-1 flex gap-1"><input aria-label={`Reply to ${m.messageid}`} className={`${inputCls} min-w-0 flex-1`} maxLength={2000} placeholder="Reply…" value={replies[m.messageid] ?? ''} onChange={e => setReplies({ ...replies, [m.messageid]: e.target.value })} /><Button variant="ghost" disabled={!replies[m.messageid]?.trim() || (m.channel === 'telegram' ? !data.configured.telegramReply : !data.configured.metaReply)} onClick={async () => { if (await run(setMsg, () => adminReplyChannel(m.messageid, replies[m.messageid].trim()), 'Reply sent')) { setReplies({ ...replies, [m.messageid]: '' }); load(); } }}>Send</Button></div>}</td><td className="pr-4 text-xs text-gray-500">{when(m.createdat)}</td><td className="pr-4"><Badge value={m.handled ? 'Confirmed' : 'Pending'} /> <span className="text-xs text-gray-500">{m.handled ? 'handled' : 'new'}</span></td><td className="text-right"><Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetChannelHandled(m.messageid, !m.handled), m.handled ? 'Marked new' : 'Marked handled')) load(); }}>{m.handled ? 'Mark new' : 'Mark handled'}</Button></td></tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
