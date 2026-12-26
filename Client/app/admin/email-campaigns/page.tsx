"use client"
import { useCallback, useEffect, useState } from 'react';
import {
  adminEmailCampaign, adminEmailCampaigns, adminCreateEmailCampaign, adminUpdateEmailCampaign,
  adminPrepareEmailCampaign, adminTestEmailCampaign, adminSendAllEmailCampaign,
  adminCancelEmailCampaign, adminDeleteEmailCampaign,
} from '@/app/api/admin';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, run, when } from '@/components/Admin/ui';

const blank = { title: '', subject: '', body: '', audience: 'all' };

const AUDIENCES: { value: string; label: string; hint: string }[] = [
  { value: 'all', label: 'Everyone', hint: 'Every account and confirmed newsletter subscriber, minus anyone who unsubscribed.' },
  { value: 'customers', label: 'Customers', hint: 'Everyone with an account, whether or not they joined the newsletter.' },
  { value: 'subscribers', label: 'Newsletter only', hint: 'Only confirmed newsletter subscribers.' },
  { value: 'promotional', label: 'Opted-in only', hint: 'Accounts that agreed to promotional email, plus the newsletter list.' },
];

const STATUS_BADGE: Record<string, string> = { draft: 'Pending', sending: 'Processing', sent: 'Delivered', cancelled: 'Cancelled' };

export default function AdminEmailCampaigns() {
  const [data, setData] = useState<{ campaigns: any[]; audienceSizes: Record<string, number> } | null>(null);
  const [f, setF] = useState({ ...blank });
  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ campaign: any; recipients: any[] } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await adminEmailCampaigns();
    if (r.status === 200) setData(r.data); else setMsg({ kind: 'error', text: r.error ?? 'Could not load campaigns' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const loadDetail = useCallback(async (id: number) => {
    const r = await adminEmailCampaign(id);
    if (r.status === 200) setDetail(r.data);
    else { setDetail(null); setMsg({ kind: 'error', text: r.error ?? 'Could not load that campaign' }); }
  }, []);
  useEffect(() => { setDetail(null); if (selected) loadDetail(selected); }, [selected, loadDetail]);

  const edit = (c: any) => {
    setEditing(c.campaignid);
    setF({ title: c.title, subject: c.subject, body: c.body, audience: c.audience });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { title: f.title.trim(), subject: f.subject.trim(), body: f.body.trim(), audience: f.audience };
    const ok = editing
      ? await run(setMsg, () => adminUpdateEmailCampaign(editing, body), 'Campaign saved')
      : await run(setMsg, () => adminCreateEmailCampaign(body), 'Campaign created');
    if (ok) { setF({ ...blank }); setEditing(null); await load(); }
    setBusy(false);
  };

  const sendAll = async (id: number, matched: number) => {
    if (!confirm(`Send this email to ${matched} recipient${matched === 1 ? '' : 's'}? This cannot be undone, and a sent campaign cannot be edited or deleted.`)) return;
    setBusy(true);
    setMsg(null);
    const r = await adminSendAllEmailCampaign(id);
    if (r.status >= 200 && r.status < 300) {
      if (r.data?.done === false) setMsg({ kind: 'error', text: `The campaign is still sending (${r.data?.sent ?? 0} sent so far). Refresh in a moment to check progress.` });
      else setMsg({ kind: 'ok', text: `Campaign sent${typeof r.data?.sent === 'number' ? ` to ${r.data.sent}` : ''}${r.data?.failed ? `, ${r.data.failed} failed` : ''}.` });
      await load(); if (selected === id) await loadDetail(id);
    } else setMsg({ kind: 'error', text: r.error ?? `Could not send the campaign (${r.status})` });
    setBusy(false);
  };

  const preview = editing
    ? data?.campaigns.find(c => c.campaignid === editing)
    : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Email campaigns</h1>
        <p className="mt-1 text-sm text-gray-600">
          Send a message to your newsletter list or your customers. Every email carries a one-click unsubscribe, and anyone
          who has unsubscribed is never included.
        </p>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Newsletter subscribers" value={data.audienceSizes.subscribers ?? 0} hint="Confirmed and still subscribed" />
          <Stat label="Customer accounts" value={data.audienceSizes.customers ?? 0} hint="Everyone with an account" />
          <Stat label="Reachable audience" value={data.audienceSizes.all ?? 0} hint="Both lists, deduplicated, minus opt-outs" />
        </div>
      )}

      <Card title={editing ? 'Edit campaign' : 'New campaign'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700">Internal title
            <input required maxLength={160} className={`${inputCls} mt-1 w-full`} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Spring sale" />
          </label>
          <label className="text-sm text-gray-700">Subject line
            <input required maxLength={200} className={`${inputCls} mt-1 w-full`} value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} placeholder="20% off everything this week" />
          </label>
          <label className="text-sm text-gray-700 sm:col-span-2">Message
            <textarea required rows={8} maxLength={20000} className={`${inputCls} mt-1 w-full`} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} placeholder="Write your message. Line breaks are kept." />
            <span className="mt-1 block text-xs text-gray-500">{f.body.length.toLocaleString()} / 20,000 characters</span>
          </label>
          <label className="text-sm text-gray-700 sm:col-span-2">Audience
            <select className={`${inputCls} mt-1 w-full`} value={f.audience} onChange={e => setF({ ...f, audience: e.target.value })}>
              {AUDIENCES.map(a => <option key={a.value} value={a.value}>{a.label}{data ? ` — ${data.audienceSizes[a.value] ?? 0} people` : ''}</option>)}
            </select>
            <span className="mt-1 block text-xs text-gray-500">{AUDIENCES.find(a => a.value === f.audience)?.hint}</span>
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button disabled={busy}>{editing ? 'Save campaign' : 'Create campaign'}</Button>
            {editing && <Button type="button" variant="ghost" onClick={() => { setEditing(null); setF({ ...blank }); }}>Cancel</Button>}
          </div>
        </form>
      </Card>

      <Card title="All campaigns">
        {!data ? <Empty>Loading&hellip;</Empty> : data.campaigns.length === 0 ? <Empty>No campaigns yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500">
                <tr><th className="py-2 pr-4">Title</th><th className="pr-4">Audience</th><th className="pr-4">Sent</th><th className="pr-4">Status</th><th className="pr-4">Created</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.campaigns.map(c => (
                  <tr key={c.campaignid}>
                    <td className="py-2 pr-4">
                      <button className="text-left font-medium text-primary-700 hover:underline" onClick={() => setSelected(c.campaignid)}>{c.title}</button>
                      <div className="text-xs text-gray-500">{c.subject}</div>
                    </td>
                    <td className="pr-4">{c.matched_count || '—'}</td>
                    <td className="pr-4">{c.sent_count}{c.failed_count > 0 && <span className="text-red-600"> ({c.failed_count} failed)</span>}</td>
                    <td className="pr-4"><Badge value={STATUS_BADGE[c.status] ?? c.status} /></td>
                    <td className="pr-4 text-xs text-gray-500">{when(c.createdat)}</td>
                    <td className="space-x-2 text-right whitespace-nowrap">
                      {c.status === 'draft' && <Button variant="ghost" onClick={() => edit(c)}>Edit</Button>}
                      {(c.status === 'draft' || c.status === 'sending') && (
                        <Button disabled={busy} onClick={() => sendAll(c.campaignid, c.matched_count || data.audienceSizes[c.audience] || 0)}>Send</Button>
                      )}
                      {(c.status === 'draft' || c.status === 'sending') && (
                        <Button variant="ghost" onClick={async () => { if (confirm('Stop this campaign? Anything not yet sent will not go out.') && await run(setMsg, () => adminCancelEmailCampaign(c.campaignid), 'Campaign cancelled')) load(); }}>Stop</Button>
                      )}
                      {(c.status === 'draft' || c.status === 'cancelled') && (
                        <Button variant="danger" onClick={async () => { if (confirm(`Delete “${c.title}”?`) && await run(setMsg, () => adminDeleteEmailCampaign(c.campaignid), 'Campaign deleted')) load(); }}>Delete</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && detail && (
        <Card title={detail.campaign.title} action={<Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>}>
          <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs uppercase text-gray-500">Subject</dt><dd className="text-gray-900">{detail.campaign.subject}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Audience</dt><dd className="text-gray-900">{AUDIENCES.find(a => a.value === detail.campaign.audience)?.label ?? detail.campaign.audience}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Matched</dt><dd className="text-gray-900">{detail.campaign.matched_count}</dd></div>
            <div><dt className="text-xs uppercase text-gray-500">Delivered / failed</dt><dd className="text-gray-900">{detail.campaign.sent_count} / {detail.campaign.failed_count}</dd></div>
          </dl>

          {detail.campaign.status === 'draft' && (
            <div className="mb-4 flex flex-wrap items-end gap-2 rounded-md bg-gray-50 p-3">
              <label className="text-sm text-gray-700">Send a test first
                <input type="email" className={`${inputCls} mt-1 block`} placeholder="you@example.com" value={testTo} onChange={e => setTestTo(e.target.value)} />
              </label>
              <Button variant="ghost" disabled={!testTo || busy} onClick={async () => { await run(setMsg, () => adminTestEmailCampaign(detail.campaign.campaignid, testTo), `Test sent to ${testTo}`); }}>
                Send test
              </Button>
              <Button variant="ghost" disabled={busy} onClick={async () => { if (await run(setMsg, () => adminPrepareEmailCampaign(detail.campaign.campaignid), 'Recipient list built')) { await loadDetail(detail.campaign.campaignid); await load(); } }}>
                Build recipient list
              </Button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Email</th><th className="pr-4">Status</th><th className="pr-4">Sent</th><th>Error</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {detail.recipients.length === 0
                  ? <tr><td colSpan={4} className="py-6 text-center text-gray-500">No recipients yet. Build the list, or just send.</td></tr>
                  : detail.recipients.map(r => (
                    <tr key={r.recipientid}>
                      <td className="py-2 pr-4">{r.email}</td>
                      <td className="pr-4"><Badge value={r.status === 'sent' ? 'Delivered' : r.status === 'failed' ? 'Failed' : r.status === 'skipped' ? 'Cancelled' : 'Pending'} /></td>
                      <td className="pr-4 text-xs text-gray-500">{r.sent_at ? when(r.sent_at) : '—'}</td>
                      <td className="text-xs text-red-600">{r.error ?? ''}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {detail.recipients.length >= 200 && <p className="mt-2 text-xs text-gray-500">Showing the first 200 recipients.</p>}
        </Card>
      )}
    </div>
  );
}
