"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { sellerApply, sellerMe } from '@/app/api/seller';
import { Button, inputCls } from '@/components/Admin/ui';
import BotTrap from '@/components/BotTrap';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';
type View = 'loading' | 'signedOut' | 'form' | 'status';

export default function Sell() {
  const [view, setView] = useState<View>('loading');
  const [seller, setSeller] = useState<any>(null);
  const [f, setF] = useState({ company_name: '', business_description: '', phone_number: '', store_url: '', payout_details: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(false);
  useEffect(() => {
    sellerMe().then(r => {
      if (r.status === 401) setView('signedOut');
      else if (r.status === 404) setView('form');
      else if (r.status === 200) { setSeller(r.data.seller); setView('status'); }
      else { setError(r.error ?? 'Something went wrong. Please try again.'); setView('form'); }
    });
  }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const trap = e.currentTarget as HTMLFormElement;
    const r = await sellerApply({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '')), accept_terms: terms, form_token: (trap.elements.namedItem('form_token') as HTMLInputElement)?.value, hp_extra: (trap.elements.namedItem('hp_extra') as HTMLInputElement)?.value });
    if (r.status === 201) { const me = await sellerMe(); if (me.status === 200) { setSeller(me.data.seller); setView('status'); } }
    else setError(r.error ?? 'We could not send your application. Please check the details.');
    setBusy(false);
  };
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div><Link href="/" className="text-sm text-primary-700 hover:underline">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900">Sell on {STORE}</h1>
          <p className="mt-2 text-gray-600">List your products, ship your own orders, and get paid for what you sell. The store keeps a small commission on each item. Applications are reviewed by our team.</p></div>
        <ul className="grid gap-3 text-sm text-gray-700 sm:grid-cols-3">
          {[['List products', 'Your own catalogue, prices and stock.'], ['Ship orders', 'Orders show only your items and the delivery address.'], ['Get paid', 'Earnings are tracked per item and paid out to you.']].map(([t, d]) => <li key={t} className="rounded-lg bg-white p-4 shadow-xs"><div className="font-semibold text-gray-900">{t}</div><div className="mt-1">{d}</div></li>)}
        </ul>
        {view === 'loading' && <p className="text-sm text-gray-500">Loading&hellip;</p>}
        {view === 'signedOut' && (
          <div className="rounded-xl bg-white p-6 shadow">
            <p className="text-gray-700">Sign in (or create a free account) first. Your seller account is linked to it.</p>
            <div className="mt-4 flex gap-3"><Link href="/sign-in?next=/sell" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link><Link href="/sign-up" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Create an account</Link></div>
          </div>
        )}
        {view === 'form' && (
          <form onSubmit={submit} className="space-y-4 rounded-xl bg-white p-6 shadow">
            <BotTrap />
            <h2 className="text-lg font-semibold text-gray-900">Apply to sell</h2>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <label className="block text-sm font-medium text-gray-900">Business name *<input required minLength={2} maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.company_name} onChange={set('company_name')} /></label>
            <label className="block text-sm font-medium text-gray-900">What do you sell?<textarea rows={4} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={f.business_description} onChange={set('business_description')} /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-gray-900">Phone<input className={`${inputCls} mt-1 w-full`} value={f.phone_number} onChange={set('phone_number')} /></label>
              <label className="block text-sm font-medium text-gray-900">Website<input type="url" className={`${inputCls} mt-1 w-full`} value={f.store_url} onChange={set('store_url')} placeholder="https://…" /></label>
            </div>
            <label className="block text-sm font-medium text-gray-900">How should we pay you?<textarea rows={3} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={f.payout_details} onChange={set('payout_details')} placeholder="Bank account or PayPal email. Only our admins see this." /></label>
            <label className="flex items-start gap-2 text-sm text-gray-700"><input required type="checkbox" className="mt-1" checked={terms} onChange={e => setTerms(e.target.checked)} /><span>I have read and accept the <Link href="/policy/seller-terms" target="_blank" className="text-primary-700 underline">seller terms</Link>.</span></label>
            <Button disabled={busy || !terms}>{busy ? 'Sending…' : 'Send application'}</Button>
            <p className="text-xs text-gray-500">You need a confirmed email address on your account to apply.</p>
          </form>
        )}
        {view === 'status' && seller && (
          <div role="status" className="rounded-xl bg-white p-6 shadow">
            <h2 className="text-lg font-semibold text-gray-900">{seller.status === 'approved' ? 'You are a seller' : seller.status === 'pending' ? 'Application received' : seller.status === 'suspended' ? 'Account suspended' : seller.status === 'closed' ? 'Account closed' : 'Application not approved'}</h2>
            <p className="mt-2 text-gray-700">{seller.status === 'pending' ? `We are reviewing ${seller.company_name}. You will get an email as soon as there is a decision.` : seller.status === 'approved' ? `${seller.company_name} is live.` : seller.status === 'suspended' ? 'Your listings are hidden for now.' : seller.status === 'closed' ? 'You closed this seller account. Contact the store if you want to sell again.' : `${seller.company_name} was not approved.`}{seller.decision_note ? ` Note from the store: ${seller.decision_note}` : ''}</p>
            {['approved', 'suspended', 'closed'].includes(seller.status) && <Link href="/seller" className="mt-4 inline-block rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Open your dashboard</Link>}
          </div>
        )}
      </div>
    </main>
  );
}
