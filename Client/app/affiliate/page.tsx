"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { affiliateApply, affiliateMe } from '@/app/api/affiliate';
import { Badge, Button, Card, Empty, Notice, Stat, inputCls, money, run, when } from '@/components/Admin/ui';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';
const statusBadge = (s: string) => s === 'approved' ? 'Confirmed' : s === 'pending' ? 'Requested' : 'Cancelled';

export default function Affiliate() {
  const [data, setData] = useState<any>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const r = await affiliateMe();
    if (r.status === 401) { setSignedOut(true); return; }
    if (r.status !== 200) { setFailed(true); setMsg({ kind: 'error', text: r.error ?? 'Could not load your affiliate account' }); return; }
    setData(r.data);
    setDetails(r.data?.affiliate?.payout_details ?? '');
  }, []);
  useEffect(() => { load(); }, [load]);

  const apply = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(setMsg, () => affiliateApply(details.trim() || undefined), 'Application sent. The store will review it.')) await load();
    setBusy(false);
  };

  const plan = data?.affiliate;
  const stats = data?.stats;
  const link = plan ? `${typeof window === 'undefined' ? '' : window.location.origin}/?aff=${plan.code}` : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setMsg({ kind: 'error', text: 'Could not copy the link. Select and copy it instead.' }); }
  };

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10 dark:bg-gray-950">
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <Link href="/" className="text-sm text-primary-700 hover:underline dark:text-primary-300">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900 dark:text-gray-100">Affiliates</h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">Share your link. When someone new orders through it, you earn a share of the goods value. Commissions are approved when the order is paid or delivered, then paid out by the store.</p>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

        {signedOut && (
          <Card title="Sign in to join">
            <p className="text-sm text-gray-700 dark:text-gray-300">Affiliate links are tied to your customer account.</p>
            <div className="mt-3 flex gap-2">
              <Link href="/sign-in?next=/affiliate" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link>
              <Link href="/sign-up" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800">Create an account</Link>
            </div>
          </Card>
        )}

        {!signedOut && !data && !failed && <p className="text-sm text-gray-500">Loading&hellip;</p>}
        {!signedOut && !data && failed && <Card title="Could not load"><Button onClick={load}>Try again</Button></Card>}

        {!signedOut && data && !plan && (
          <Card title="Apply to the programme">
            <form onSubmit={apply} className="space-y-3">
              <label className="block text-sm font-medium text-gray-900 dark:text-gray-100">How should the store pay you?<textarea rows={3} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={details} onChange={e => setDetails(e.target.value)} placeholder="PayPal email, bank details, or how you would like to be paid" /></label>
              <p className="text-xs text-gray-500">The store reviews applications. Self-referrals and orders from existing customers do not earn a commission.</p>
              <Button disabled={busy}>Send application</Button>
            </form>
          </Card>
        )}

        {!signedOut && plan && plan.status !== 'approved' && (
          <Card title="Your application">
            <div className="flex flex-wrap items-center gap-2"><Badge value={statusBadge(plan.status)} /><span className="text-sm capitalize text-gray-600 dark:text-gray-400">{plan.status}</span></div>
            <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
              {plan.status === 'pending' ? 'The store is reviewing your application. You will get an email when there is a decision.'
                : plan.status === 'suspended' ? 'Your affiliate account is paused. Contact the store for details.'
                  : `Your application was not approved.${plan.decision_note ? ` Note from the store: ${plan.decision_note}` : ''}`}
            </p>
            {plan.status === 'rejected' && (
              <form onSubmit={apply} className="mt-4 space-y-2 border-t border-gray-200 pt-4 dark:border-gray-800">
                <p className="text-sm text-gray-700 dark:text-gray-300">You can apply again.</p>
                <Button disabled={busy}>Apply again</Button>
              </form>
            )}
          </Card>
        )}

        {!signedOut && plan?.status === 'approved' && (
          <>
            <Card title="Your link">
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md bg-gray-100 px-3 py-2 text-sm text-gray-800 dark:bg-gray-800 dark:text-gray-200">{link}</code>
                <Button variant="ghost" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
              </div>
              <p className="mt-2 text-xs text-gray-500">You earn {plan.commission_percent === null ? 'the store’s default rate' : `${Number(plan.commission_percent)}%`} of the goods value on a new customer’s first order. The link is remembered for the store’s referral window.</p>
            </Card>
            {stats && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <Stat label="Clicks" value={stats.clicks} hint={`${stats.clicks30} in the last 30 days`} />
                <Stat label="Awaiting approval" value={stats.pending} />
                <Stat label="Approved orders" value={stats.approved} />
                <Stat label="Ready to pay" value={money(stats.unpaid)} />
                <Stat label="Earned so far" value={money(stats.earned)} />
                <Stat label="Paid out" value={money(data.payouts.reduce((n: number, p: any) => n + Number(p.amount), 0))} />
              </div>
            )}
            <Card title="Payouts">
              {!data.payouts?.length ? <Empty>No payouts yet.</Empty> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Date</th><th className="pr-4">Method</th><th className="pr-4">Reference</th><th className="text-right">Amount</th></tr></thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">{data.payouts.map((p: any) => <tr key={p.payoutid}><td className="py-2 pr-4">{when(p.createdat)}</td><td className="pr-4">{p.method}</td><td className="pr-4 text-gray-600 dark:text-gray-400">{p.reference ?? '—'}</td><td className="text-right font-medium">{money(p.amount)}</td></tr>)}</tbody></table></div>
              )}
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
