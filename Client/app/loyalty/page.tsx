"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { loyaltyMe } from '@/app/api/loyalty';
import { Badge, Card, Empty, Notice, Stat, money, when } from '@/components/Admin/ui';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';

export default function Loyalty() {
  const [data, setData] = useState<any>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  useEffect(() => {
    loyaltyMe().then(r => {
      if (r.status === 401) setSignedOut(true);
      else if (r.status === 200) setData(r.data);
      else setMsg({ kind: 'error', text: r.error ?? 'Could not load your rewards' });
    });
  }, []);
  const s = data?.settings;
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10 dark:bg-gray-950">
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <Link href="/" className="text-sm text-primary-700 hover:underline dark:text-primary-300">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900 dark:text-gray-100">Rewards</h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">Earn points on paid orders and spend them on a later one. Points are used automatically when your balance reaches the minimum.</p>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {signedOut && <Card title="Sign in to see your points"><Link href="/sign-in?next=/loyalty" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link></Card>}
        {!signedOut && !data && <p className="text-sm text-gray-500">Loading&hellip;</p>}
        {!signedOut && data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Points" value={data.balance} />
              <Stat label="Worth" value={money(data.value)} />
              <Stat label="Tier" value={data.tier.name} hint={data.tier.next ? `${data.tier.next - data.lifetime} points to ${data.tier.nextName}` : 'Top tier'} />
              <Stat label="Lifetime points" value={data.lifetime} />
            </div>
            <Card title="How it works">
              <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
                <li>You earn 1 point for every {money(s.spend_per_point)} of goods on a paid order.</li>
                <li>Each point is worth {money(s.point_value)} when spent.</li>
                <li>You can spend points once you have at least {s.min_redeem}; they are applied to your next checkout automatically.</li>
                <li>Points from an order expire after {s.expiry_days} days. Cancel or refund an order and its points are reversed.</li>
              </ul>
            </Card>
            <Card title="Points history">
              {!data.history.length ? <Empty>No points yet. Your first paid order starts it.</Empty> : (
                <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">{data.history.map((h: any, i: number) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2"><span className="capitalize text-gray-700 dark:text-gray-300">{h.reason.replace(/_/g, ' ')}<span className="ml-2 text-xs text-gray-500">{when(h.createdat)}{h.expires_at ? ` · expires ${String(h.expires_at).slice(0, 10)}` : ''}</span></span><span className={h.points > 0 ? 'font-medium text-green-600' : 'font-medium text-gray-700 dark:text-gray-300'}>{h.points > 0 ? '+' : ''}{h.points}</span></li>
                ))}</ul>
              )}
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
