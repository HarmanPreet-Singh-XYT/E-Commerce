"use client"
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { riderApply, riderMe } from '@/app/api/rider';
import { Badge, Button, Card, Notice, inputCls, run, when } from '@/components/Admin/ui';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';
const badge = (s: string) => s === 'approved' ? 'Confirmed' : s === 'pending' ? 'Requested' : 'Cancelled';

export default function BecomeRider() {
  const [data, setData] = useState<any>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [f, setF] = useState({ phone: '', vehicle: '', payout_details: '' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const r = await riderMe();
    if (r.status === 401) setSignedOut(true);
    else if (r.status === 200) setData(r.data);
    else { setFailed(true); setMsg({ kind: 'error', text: r.error ?? 'Could not load your rider account' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const apply = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run(setMsg, () => riderApply({ phone: f.phone.trim() || undefined, vehicle: f.vehicle.trim() || undefined, payout_details: f.payout_details.trim() || undefined }), 'Application sent. The store will review it.')) await load();
    setBusy(false);
  };

  const rider = data?.rider;
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10 dark:bg-gray-950">
      <div className="mx-auto max-w-2xl space-y-5">
        <div>
          <Link href="/" className="text-sm text-primary-700 hover:underline dark:text-primary-300">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900 dark:text-gray-100">Deliver with {STORE}</h1>
          <p className="mt-2 text-gray-600 dark:text-gray-400">Pick up orders from the store, deliver them to customers, and record cash collected. You use your normal customer account.</p>
        </div>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {signedOut && <Card title="Sign in to apply"><Link href="/sign-in?next=/become-a-rider" className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link></Card>}
        {!signedOut && !data && !failed && <p className="text-sm text-gray-500">Loading&hellip;</p>}
        {!signedOut && !data && failed && <Card title="Could not load"><Button onClick={load}>Try again</Button></Card>}
        {!signedOut && data && rider && rider.status !== 'rejected' && (
          <Card title="Your rider account">
            <div className="flex flex-wrap items-center gap-2"><Badge value={badge(rider.status)} /><span className="text-sm capitalize text-gray-600 dark:text-gray-400">{rider.status}</span></div>
            <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">{rider.status === 'pending' ? 'The store is reviewing your application.' : rider.status === 'approved' ? 'You are approved. Open your deliveries to start.' : 'Your rider account is paused. Contact the store.'}</p>
            {rider.status === 'approved' && <Link href="/rider" className="mt-3 inline-block rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Open deliveries</Link>}
          </Card>
        )}
        {!signedOut && data && (!rider || rider.status === 'rejected') && (
          <Card title={rider ? 'Apply again' : 'Apply to deliver'}>
            <form onSubmit={apply} className="space-y-3">
              <label className="block text-sm font-medium text-gray-900 dark:text-gray-100">Phone<input type="tel" required autoComplete="tel" className={`${inputCls} mt-1 w-full`} maxLength={32} value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
              <label className="block text-sm font-medium text-gray-900 dark:text-gray-100">Vehicle<input required minLength={2} className={`${inputCls} mt-1 w-full`} maxLength={40} placeholder="Bike, scooter, car…" value={f.vehicle} onChange={e => setF({ ...f, vehicle: e.target.value })} /></label>
              <label className="block text-sm font-medium text-gray-900 dark:text-gray-100">How should the store pay you?<textarea rows={3} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={f.payout_details} onChange={e => setF({ ...f, payout_details: e.target.value })} /></label>
              <Button disabled={busy}>Send application</Button>
            </form>
          </Card>
        )}
      </div>
    </main>
  );
}
