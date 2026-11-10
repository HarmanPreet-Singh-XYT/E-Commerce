"use client"
import { useEffect, useState } from 'react';
import { sellerClose, sellerMe, sellerSaveProfile, sellerStripeOnboard, sellerStripeStatus } from '@/app/api/seller';
import { Button, Card, Notice, inputCls, run } from '@/components/Admin/ui';
import ImageUpload from '@/components/Admin/ImageUpload';

export default function SellerProfile() {
  const [s, setS] = useState<any>(null);
  const [f, setF] = useState({ company_name: '', business_description: '', phone_number: '', store_url: '', payout_details: '', tagline: '', shipping_policy: '', return_policy: '', profile_image_url: '', banner_url: '', shipping_rate: '', free_shipping_over: '' });
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stripe, setStripe] = useState<{ connected: boolean; ready: boolean } | null>(null);
  useEffect(() => { sellerMe().then(r => { if (r.status === 200) { const x = r.data.seller; setS(x); setF({ company_name: x.company_name ?? '', business_description: x.business_description ?? '', phone_number: x.phone_number ?? '', store_url: x.store_url ?? '', payout_details: x.payout_details ?? '', tagline: x.tagline ?? '', shipping_policy: x.shipping_policy ?? '', return_policy: x.return_policy ?? '', profile_image_url: x.profile_image_url ?? '', banner_url: x.banner_url ?? '', shipping_rate: x.shipping_rate ?? '', free_shipping_over: x.free_shipping_over ?? '' }); } else setMsg({ kind: 'error', text: r.error ?? 'Could not load your profile' }); }); }, []);
  useEffect(() => { sellerStripeStatus().then(r => r.status === 200 && setStripe(r.data)); }, []);
  const connect = async () => {
    setBusy(true);
    const r = await sellerStripeOnboard();
    if (r.status === 200 && r.data?.url) { window.location.href = r.data.url; return; }
    setMsg({ kind: 'error', text: r.error ?? 'Could not start the Stripe setup. Please try again.' });
    setBusy(false);
  };
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await run(setMsg, () => sellerSaveProfile(f), 'Profile saved'); setBusy(false); };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Store profile</h1>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {s && <p className="text-sm text-gray-600">The store keeps a {Number(s.commission_percent)}% commission on each item you sell{s.custom_commission ? ' (a rate agreed for your account)' : ''}.</p>}
      <Card title="Automatic payouts">
        {stripe?.ready
          ? <p className="text-sm text-green-700">Your Stripe account is connected. The store can pay you straight into it.</p>
          : <>
              <p className="text-sm text-gray-700">{stripe?.connected ? 'Your Stripe setup is not finished yet.' : 'Connect a Stripe account to get paid automatically, instead of waiting for a manual transfer.'}</p>
              <div className="mt-3"><Button type="button" disabled={busy} onClick={connect}>{stripe?.connected ? 'Continue Stripe setup' : 'Set up automatic payouts'}</Button></div>
            </>}
        <p className="mt-2 text-xs text-gray-500">Stripe collects your identity and bank details on its own secure page; the store never sees them.</p>
      </Card>
      {!s ? <p className="text-sm text-gray-500">Loading&hellip;</p> : <Card><form onSubmit={save} className="space-y-4">
        <label className="block text-sm text-gray-700">Business name<input required minLength={2} maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.company_name} onChange={set('company_name')} /></label>
        <label className="block text-sm text-gray-700">About your business<textarea rows={4} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={f.business_description} onChange={set('business_description')} /><span className="text-xs text-gray-500">Shown on your public store page.</span></label>
        <label className="block text-sm text-gray-700">Phone<input className={`${inputCls} mt-1 w-full`} value={f.phone_number} onChange={set('phone_number')} /></label>
        <label className="block text-sm text-gray-700">Website<input type="url" className={`${inputCls} mt-1 w-full`} value={f.store_url} onChange={set('store_url')} placeholder="https://…" /></label>
        <label className="block text-sm text-gray-700">How should we pay you?<textarea rows={3} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={f.payout_details} onChange={set('payout_details')} placeholder="Bank account (IBAN / account and routing number), PayPal email…" /><span className="text-xs text-gray-500">Only the store’s admins can see this.</span></label>
        <fieldset className="space-y-4 border-t pt-4">
          <legend className="text-sm font-semibold text-gray-900">What shoppers see on your store page</legend>
          <label className="block text-sm text-gray-700">Tagline<input maxLength={160} className={`${inputCls} mt-1 w-full`} value={f.tagline} onChange={set('tagline')} placeholder="A short line under your name" /></label>
          {(['profile_image_url', 'banner_url'] as const).map(k => (
            <div key={k} className="text-sm text-gray-700">
              <span>{k === 'banner_url' ? 'Banner picture' : 'Logo'}</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {f[k] && <img src={f[k]} alt="" className={k === 'banner_url' ? 'h-9 w-24 rounded border object-cover' : 'h-9 w-9 rounded border object-cover'} />}
                <ImageUpload label={f[k] ? 'Replace' : 'Upload image'} onUploaded={url => setF(prev => ({ ...prev, [k]: url }))} />
                <input type="text" aria-label={`${k === 'banner_url' ? 'Banner' : 'Logo'} link`} placeholder="or paste a link (https://…)" maxLength={255} className={`${inputCls} min-w-0 flex-1`} value={f[k]} onChange={set(k)} />
                {f[k] && <Button type="button" variant="ghost" onClick={() => setF(prev => ({ ...prev, [k]: '' }))}>Remove</Button>}
              </div>
            </div>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-gray-700">Your shipping fee ($)<input type="number" min="0" max="1000" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.shipping_rate} onChange={set('shipping_rate')} placeholder="Store's standard rate" />
              <span className="mt-1 block text-xs text-gray-500">Charged once per order for your items. Leave empty to use the store&rsquo;s standard shipping.</span></label>
            <label className="block text-sm text-gray-700">Free shipping over ($)<input type="number" min="0" max="100000" step="0.01" className={`${inputCls} mt-1 w-full`} value={f.free_shipping_over} onChange={set('free_shipping_over')} placeholder="Never" disabled={f.shipping_rate === ''} />
              <span className="mt-1 block text-xs text-gray-500">When your items in an order reach this amount, shipping for them is free.</span></label>
          </div>
          <label className="block text-sm text-gray-700">Shipping information<textarea rows={3} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={f.shipping_policy} onChange={set('shipping_policy')} placeholder="Where you ship from, how long it takes" /></label>
          <label className="block text-sm text-gray-700">Returns information<textarea rows={3} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={f.return_policy} onChange={set('return_policy')} placeholder="What you accept back and how" /></label>
        </fieldset>
        <Button disabled={busy}>Save profile</Button>
      </form></Card>}
      {s?.status === 'approved' && (
        <Card title="Close seller account">
          <p className="text-sm text-gray-600">Stop selling. Your listings come off sale. Your orders, earnings and payouts stay on record and visible here. You need to have shipped and delivered every open order first.</p>
          <div className="mt-3"><Button variant="danger" disabled={busy} onClick={async () => { if (!confirm('Close your seller account? Your products will be hidden.')) return; setBusy(true); if (await run(setMsg, () => sellerClose(), 'Your seller account is closed')) { window.location.href = '/seller'; return; } setBusy(false); }}>Close my seller account</Button></div>
        </Card>
      )}
    </div>
  );
}
