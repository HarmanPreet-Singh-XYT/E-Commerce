"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminDeleteMessage, adminMessages, adminSetMessageHandled } from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Pager, inputCls, run, when } from '@/components/Admin/ui';
import { useStaffRole } from '@/components/Admin/useStaffRole';

export default function AdminMessages() {
  const support = useStaffRole() === 'support';
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const load = useCallback(async () => {
    const r = await adminMessages({ page, status: status || undefined });
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load messages' });
  }, [page, status]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Messages {data && <span className="text-base font-normal text-gray-500">({data.open} open)</span>}</h1>
      <select aria-label="Filter messages" className={inputCls} value={status} onChange={e => { setPage(1); setStatus(e.target.value); }}>
        <option value="open">Open</option><option value="handled">Handled</option><option value="">All</option>
      </select>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!data ? <Empty>Loading&hellip;</Empty> : data.messages.length === 0 ? <Card><Empty>No messages here.</Empty></Card> : (
        <div className="space-y-3">
          {data.messages.map((m: any) => (
            <Card key={m.queryid}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{m.name}</span><Badge value={m.handled_at ? 'Delivered' : 'Requested'} />
                    <span className="text-gray-500">{when(m.createdat)}</span>{m.mail_status && m.mail_status !== 'sent' && <span className="text-xs text-amber-700">(email to support: {m.mail_status})</span>}</div>
                  <div className="text-gray-600"><a className="text-primary-700 hover:underline" href={`mailto:${m.email}`}>{m.email}</a> &middot; {m.phone} &middot; prefers {m.method}</div>
                  <p className="whitespace-pre-wrap border-l-2 border-gray-200 pl-3 text-gray-900">{m.message}</p>
                </div>
                <div className="flex gap-2"><Button variant="ghost" onClick={async () => { if (await run(setMsg, () => adminSetMessageHandled(m.queryid, !m.handled_at), m.handled_at ? 'Reopened' : 'Marked handled')) load(); }}>{m.handled_at ? 'Reopen' : 'Mark handled'}</Button>{!support && <Button variant="danger" onClick={async () => { if (confirm('Delete this message for good?') && await run(setMsg, () => adminDeleteMessage(m.queryid), 'Message deleted')) load(); }}>Delete</Button>}</div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
    </div>
  );
}
