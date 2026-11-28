"use client"
import { useCallback, useEffect, useState } from 'react';
import { adminAuditLog, adminEmailLog, adminResendEmail } from '@/app/api/admin';
import { describeAction } from '@/components/Admin/describeAction';
import { Badge, Card, Empty, Notice, Pager, inputCls, when } from '@/components/Admin/ui';

export default function AdminActivity() {
  const [tab, setTab] = useState<'audit' | 'email'>('audit');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    setData(null);
    const r = tab === 'audit' ? await adminAuditLog({ page, q: query }) : await adminEmailLog({ page, q: query, status });
    if (r.status === 200) { setData(r.data); setError(null); } else setError(r.error ?? 'Could not load the log');
  }, [tab, page, query, status]);
  useEffect(() => { load(); }, [load]);
  const resend = async (id: number) => {
    setNote(null);
    const r = await adminResendEmail(id);
    if (r.status === 200) setNote('Email sent'); else setError(r.error ?? 'Could not resend');
    load();
  };
  const switchTab = (t: 'audit' | 'email') => { setTab(t); setPage(1); setQ(''); setQuery(''); setStatus(''); };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Activity</h1>
      <div className="flex gap-2" role="tablist">
        {(['audit', 'email'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => switchTab(t)} className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>{t === 'audit' ? 'Admin changes' : 'Emails sent'}</button>)}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(q); }}>
        <input aria-label="Search" className={`${inputCls} w-72`} placeholder={tab === 'audit' ? 'Admin, path or detail' : 'Recipient, template or subject'} value={q} onChange={e => setQ(e.target.value)} />
        {tab === 'email' && <select aria-label="Status" className={inputCls} value={status} onChange={e => { setPage(1); setStatus(e.target.value); }}><option value="">Any status</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="skipped">Skipped</option></select>}
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      {note && <Notice kind="ok">{note}</Notice>}
      <Card>
        {!data ? <Empty>Loading&hellip;</Empty> : (tab === 'audit' ? data.entries : data.emails).length === 0 ? <Empty>Nothing logged.</Empty> : tab === 'audit' ? (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">When</th><th className="pr-4">Admin</th><th className="pr-4">Action</th><th className="pr-4">Result</th><th>Details</th></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.entries.map((e: any) => (
              <tr key={e.auditid}><td className="whitespace-nowrap py-2 pr-4">{when(e.createdat)}</td><td className="pr-4">{e.admin ?? 'System'}</td>
                <td className="pr-4"><span className="font-medium text-gray-900">{describeAction(e.method, e.path)}</span><span className="block font-mono text-xs text-gray-400">{e.method} {e.path}</span></td>
                <td className="pr-4"><Badge value={e.status < 400 ? 'Delivered' : 'Failed'} label={e.status < 400 ? 'Done' : 'Rejected'} /> <span className="text-xs text-gray-500">{e.status}</span></td>
                <td className="max-w-xs text-xs text-gray-600">{e.body && Object.keys(e.body).length > 0
                  ? <details><summary className="cursor-pointer text-primary-700">Details</summary><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono">{JSON.stringify(e.body, null, 2)}</pre></details>
                  : <span className="text-gray-400">None</span>}</td></tr>
            ))}</tbody></table></div>
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">When</th><th className="pr-4">To</th><th className="pr-4">Template</th><th className="pr-4">Subject</th><th>Status</th><th /></tr></thead>
            <tbody className="divide-y divide-gray-100">{data.emails.map((e: any) => (
              <tr key={e.emailid}><td className="whitespace-nowrap py-2 pr-4">{when(e.createdat)}</td><td className="pr-4">{e.recipient}</td><td className="pr-4 font-mono text-xs">{e.template}</td><td className="pr-4">{e.subject}</td>
                <td><Badge value={e.status === 'sent' ? 'Confirmed' : e.status === 'failed' ? 'Failed' : 'Pending'} /> <span className="text-xs text-gray-500">{e.status}</span>{e.error && <div className="max-w-xs truncate text-xs text-red-600" title={e.error}>{e.error}</div>}
                  {e.status === 'failed' && <div className="text-xs text-gray-500">{e.attempts} {e.attempts === 1 ? 'try' : 'tries'}{e.next_retry_at ? `, next automatic retry ${when(e.next_retry_at)}` : e.can_resend ? ', automatic retries finished' : ''}</div>}</td>
                <td className="text-right">{e.can_resend && e.status !== 'sent' && <button onClick={() => resend(e.emailid)} className="rounded-md border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">Resend</button>}</td></tr>
            ))}</tbody></table></div>
        )}
        {data && <Pager page={page} total={data.total} limit={data.limit} onPage={setPage} />}
      </Card>
    </div>
  );
}
