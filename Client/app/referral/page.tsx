"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { referralMe } from '@/app/api/referral';
import { Badge, Button, Card, Empty, Notice, Stat, money, when } from '@/components/Admin/ui';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';
const badge = (s: string) => s === 'rewarded' ? 'Confirmed' : s === 'pending' ? 'Requested' : 'Cancelled';

export default function Referral() {
  const [data, setData] = useState<any>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await referralMe();
    if (r.status === 401) { setSignedOut(true); return; }
    if (r.status === 200) setData(r.data);
    else setMsg({ kind: 'error', text: r.error ?? 'Could not load your referrals' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const link = data ? `${typeof window === 'undefined' ? '' : window.location.origin}/?ref=${data.code}` : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setMsg({ kind: 'error', text: 'Could not copy the link. Select and copy it instead.' }); }
  };

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10 dark:bg-gray-950">
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <Link href="/" className="text-sm text-primary-700 hover:underline dark:text-primary-300">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900 dark:text-gray-100">Refer &amp; earn</h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">Invite a friend. When their first order qualifies, you both get store credit for a future order. Credit is applied automatically at checkout, up to the store’s limit.</p>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

        {signedOut && (
          <Card title="Sign in to get your link">
            <p className="text-sm text-gray-700 dark:text-gray-300">Referral credit is tied to your customer account.</p>
            <div className="mt-3 flex gap-2">
              <Link href="/sign-in?next=/referral" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link>
              <Link href="/sign-up" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800">Create an account</Link>
            </div>
          </Card>
        )}

        {!signedOut && !data && <p className="text-sm text-gray-500">Loading&hellip;</p>}
        {!signedOut && data && (
          <>
            <Card title="Your invite link">
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md bg-gray-100 px-3 py-2 text-sm text-gray-800 dark:bg-gray-800 dark:text-gray-200">{link}</code>
                <Button variant="ghost" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
              </div>
              <p className="mt-2 text-xs text-gray-500">Your code: <span className="font-mono">{data.code}</span>. Friends who create an account after opening this link are counted once.</p>
            </Card>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Stat label="Store credit" value={money(data.balance)} />
              <Stat label="Friends invited" value={data.referrals.length} />
              <Stat label="Rewarded" value={data.referrals.filter((r: any) => r.status === 'rewarded').length} />
            </div>

            <Card title="Invited friends">
              {!data.referrals.length ? <Empty>No one has used your link yet.</Empty> : (
                <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-gray-500"><tr><th className="py-2 pr-4">Friend</th><th className="pr-4">Status</th><th className="pr-4">Invited</th><th>Rewarded</th></tr></thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">{data.referrals.map((r: any) => (
                    <tr key={r.referralid}><td className="py-2 pr-4">{r.username}<div className="text-xs text-gray-500">{r.email}</div></td><td className="pr-4"><Badge value={badge(r.status)} /> <span className="text-xs capitalize text-gray-500">{r.status}</span></td><td className="pr-4 text-xs text-gray-500">{when(r.createdat)}</td><td className="text-xs text-gray-500">{r.qualified_at ? when(r.qualified_at) : '—'}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </Card>

            <Card title="Store credit history">
              {!data.history.length ? <Empty>No credit yet.</Empty> : (
                <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">{data.history.map((t: any, i: number) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2"><span className="capitalize text-gray-700 dark:text-gray-300">{t.reason.replace(/_/g, ' ')}<span className="ml-2 text-xs text-gray-500">{when(t.createdat)}</span></span><span className={Number(t.amount) > 0 ? 'font-medium text-green-600' : 'font-medium text-gray-700 dark:text-gray-300'}>{Number(t.amount) > 0 ? '+' : ''}{money(t.amount)}</span></li>
                ))}</ul>
              )}
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
