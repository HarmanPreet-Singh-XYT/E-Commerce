"use client"
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { onboardingSteps, sellerApply, sellerMe, vendorConfig } from '@/app/api/seller';
import { Button, inputCls } from '@/components/Admin/ui';
import BotTrap from '@/components/BotTrap';

const STORE = process.env.NEXT_PUBLIC_STORE_NAME || 'our store';
type View = 'loading' | 'signedOut' | 'form' | 'status' | 'error';

export default function Sell() {
  const [view, setView] = useState<View>('loading');
  const [seller, setSeller] = useState<any>(null);
  const [f, setF] = useState({ company_name: '', business_description: '', phone_number: '', store_url: '', payout_details: '' });
  const [steps, setSteps] = useState<any[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [config, setConfig] = useState<any>(null);
  const [planid, setPlanid] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(false);
  const load = () => {
    setView('loading');
    setError(null);
    sellerMe().then(r => {
      if (r.status === 401) setView('signedOut');
      else if (r.status === 404) setView('form');
      else if (r.status === 200) { setSeller(r.data.seller); setView('status'); }
      else { setError(r.error ?? 'We could not load your seller account right now. Please try again.'); setView('error'); }
    });
    onboardingSteps().then(r => { if (r.status === 200) setSteps(r.data?.steps ?? []); });
    vendorConfig().then(r => { if (r.status === 200) setConfig(r.data); });
  };
  useEffect(() => { load(); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const trap = e.currentTarget as HTMLFormElement;
    const r = await sellerApply({
      ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== '')), accept_terms: terms, answers,
      ...(planid ? { planid } : {}),
      form_token: (trap.elements.namedItem('form_token') as HTMLInputElement)?.value, hp_extra: (trap.elements.namedItem('hp_extra') as HTMLInputElement)?.value,
    });
    if (r.status === 201) {
      const me = await sellerMe();
      if (me.status === 200) { setSeller(me.data.seller); setView('status'); }
      else { setError('Your application was sent, but we could not load its status. Please refresh the page.'); setView('error'); }
    }
    else setError(r.error ?? 'We could not send your application. Please check the details.');
    setBusy(false);
  };
  if (view === 'loading') return <main className="min-h-screen bg-gray-50 px-4 py-10"><p className="mx-auto max-w-2xl text-sm text-gray-500">Loading&hellip;</p></main>;
  if (view === 'error') return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-4 rounded-xl bg-white p-6 shadow">
        <h1 className="text-2xl font-semibold text-gray-900">Something went wrong</h1>
        <p role="alert" className="text-sm text-red-700">{error ?? 'Please try again in a moment.'}</p>
        <div className="flex gap-3"><Button type="button" onClick={load}>Try again</Button><Link href="/" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Back to store</Link></div>
      </div>
    </main>
  );
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div><Link href="/" className="text-sm text-primary-700 hover:underline">&larr; Back to {STORE}</Link>
          <h1 className="mt-3 text-3xl font-semibold text-gray-900">Sell on {STORE}</h1>
          <p className="mt-2 text-gray-600">List your products, ship your own orders, and get paid for what you sell. The store keeps a small commission on each item. Applications are reviewed by our team.</p></div>
        <ul className="grid gap-3 text-sm text-gray-700 sm:grid-cols-3">
          {[['List products', 'Your own catalogue, prices and stock.'], ['Ship orders', 'Orders show only your items and the delivery address.'], ['Get paid', 'Earnings are tracked per item and paid out to you.']].map(([t, d]) => <li key={t} className="rounded-lg bg-white p-4 shadow-xs"><div className="font-semibold text-gray-900">{t}</div><div className="mt-1">{d}</div></li>)}
        </ul>
        {view === 'signedOut' && (
          <div className="rounded-xl bg-white p-6 shadow">
            <p className="text-gray-700">Sign in (or create a free account) first. Your seller account is linked to it.</p>
            <div className="mt-4 flex gap-3"><Link href="/sign-in?next=/sell" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Sign in</Link><Link href="/sign-up?next=/sell" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Create an account</Link></div>
          </div>
        )}
        {view === 'form' && (config?.registrationOpen === false ? (
          <div className="rounded-xl bg-white p-6 shadow">
            <h2 className="text-lg font-semibold text-gray-900">Applications are closed</h2>
            <p className="mt-2 text-sm text-gray-600">We are not accepting new sellers at the moment. Please check back later.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 rounded-xl bg-white p-6 shadow">
            <BotTrap />
            <h2 className="text-lg font-semibold text-gray-900">Apply to sell</h2>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <label className="block text-sm font-medium text-gray-900">Business name *<input autoComplete="organization" placeholder="Your business name" required minLength={2} maxLength={255} className={`${inputCls} mt-1 w-full`} value={f.company_name} onChange={set('company_name')} /></label>
            <label className="block text-sm font-medium text-gray-900">What do you sell?<textarea rows={4} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={f.business_description} onChange={set('business_description')} /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-gray-900">Phone<input type="tel" autoComplete="tel" placeholder="Phone number" className={`${inputCls} mt-1 w-full`} value={f.phone_number} onChange={set('phone_number')} /></label>
              <label className="block text-sm font-medium text-gray-900">Website<input type="url" className={`${inputCls} mt-1 w-full`} value={f.store_url} onChange={set('store_url')} placeholder="https://…" /></label>
            </div>
            <label className="block text-sm font-medium text-gray-900">How should we pay you?<textarea rows={3} maxLength={1000} className={`${inputCls} mt-1 w-full`} value={f.payout_details} onChange={set('payout_details')} placeholder="Bank account or PayPal email. Only our admins see this." /></label>
            {config?.requirePlan && (
              <div>
                <p className="text-sm font-medium text-gray-900">Choose a plan *</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(config.plans ?? []).map((p: any) => (
                    <label key={p.planid} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${planid === p.planid ? 'border-primary-600 bg-primary-50' : 'border-gray-200'}`}>
                      <input type="radio" name="planid" required checked={planid === p.planid} onChange={() => setPlanid(p.planid)} className="mt-1" />
                      <span><span className="font-medium text-gray-900">{p.name}</span><span className="mt-0.5 block text-xs text-gray-600">${Number(p.monthly_fee).toFixed(2)}/month · {Number(p.commission_percent)}% commission{Number(p.trial_days) > 0 ? ` · ${p.trial_days}-day trial` : ''}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {steps.length > 0 && (
              <div className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
                <p className="text-sm font-semibold text-gray-900">A few more questions</p>
                {steps.map((step: any) => (
                  <section key={step.stepid} className="space-y-3">
                    <h3 className="text-sm font-medium text-gray-900">{step.title}{step.required ? ' *' : ''}</h3>
                    {(step.fields ?? []).map((field: any) => {
                      const required = step.required && field.required !== false;
                      const id = `q-${step.stepid}-${field.key}`;
                      const value = answers[field.key];
                      if (field.type === 'checkbox') {
                        return <label key={field.key} className="flex items-center gap-2 text-sm text-gray-700"><input id={id} type="checkbox" required={required} checked={!!value} onChange={e => setAnswers(a => ({ ...a, [field.key]: e.target.checked }))} /> {field.label}{required ? ' *' : ''}</label>;
                      }
                      if (field.type === 'textarea') {
                        return <label key={field.key} className="block text-sm font-medium text-gray-900">{field.label}{required ? ' *' : ''}<textarea id={id} required={required} rows={3} maxLength={2000} className={`${inputCls} mt-1 w-full`} value={typeof value === 'string' ? value : ''} onChange={e => setAnswers(a => ({ ...a, [field.key]: e.target.value }))} /></label>;
                      }
                      if (field.type === 'select') {
                        return <label key={field.key} className="block text-sm font-medium text-gray-900">{field.label}{required ? ' *' : ''}<select id={id} required={required} className={`${inputCls} mt-1 w-full`} value={typeof value === 'string' ? value : ''} onChange={e => setAnswers(a => ({ ...a, [field.key]: e.target.value }))}><option value="">Choose…</option>{(field.options ?? []).map((o: string) => <option key={o} value={o}>{o}</option>)}</select></label>;
                      }
                      if (field.type === 'file') {
                        const uploaded = typeof value === 'string' ? value : '';
                        return (
                          <div key={field.key}>
                            <label className="block text-sm font-medium text-gray-900">{field.label}{required ? ' *' : ''}
                              <input id={id} type="file" required={required && !uploaded} accept="image/png,image/jpeg,image/gif,image/webp,application/pdf" className={`${inputCls} mt-1 w-full`} onChange={async e => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                const pdf = file.type === 'application/pdf';
                                if (file.size > (pdf ? 10 : 5) * 1024 * 1024) { setError(pdf ? 'Documents can be at most 10 MB.' : 'Images can be at most 5 MB.'); return; }
                                setUploading(field.key); setError(null);
                                try {
                                  const res = await fetch(`/api/upload?as=${pdf ? 'applicant-doc' : 'applicant'}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
                                  const data = await res.json().catch(() => ({}));
                                  if (res.ok && data.url) setAnswers(a => ({ ...a, [field.key]: data.url }));
                                  else setError(data.error ?? 'Could not upload that file.');
                                } catch { setError('Could not upload that file. Please try again.'); }
                                setUploading(null);
                              }} />
                            </label>
                            <p className="mt-1 text-xs text-gray-500">JPEG, PNG, GIF or WebP up to 5 MB, or a PDF up to 10 MB.</p>
                            {uploading === field.key && <p role="status" className="mt-1 text-xs text-gray-600">Uploading&hellip;</p>}
                            {uploaded && <p className="mt-1 text-xs text-gray-600">Uploaded. <a href={uploaded} target="_blank" rel="noopener noreferrer" className="text-primary-700 underline">View file</a> · <button type="button" className="text-primary-700 underline" onClick={() => setAnswers(a => ({ ...a, [field.key]: '' }))}>Remove</button></p>}
                          </div>
                        );
                      }
                      return <label key={field.key} className="block text-sm font-medium text-gray-900">{field.label}{required ? ' *' : ''}<input id={id} required={required} maxLength={200} className={`${inputCls} mt-1 w-full`} value={typeof value === 'string' ? value : ''} onChange={e => setAnswers(a => ({ ...a, [field.key]: e.target.value }))} /></label>;
                    })}
                  </section>
                ))}
              </div>
            )}
            <label className="flex items-start gap-2 text-sm text-gray-700"><input required type="checkbox" className="mt-1" checked={terms} onChange={e => setTerms(e.target.checked)} /><span>I have read and accept the <Link href="/policy/seller-terms" target="_blank" className="text-primary-700 underline">seller terms</Link>.</span></label>
            <Button disabled={busy || uploading !== null || !terms || (config?.requirePlan && !planid)}>{busy ? 'Sending…' : uploading ? 'Uploading…' : 'Send application'}</Button>
            <p className="text-xs text-gray-500">You need a confirmed email address on your account to apply.</p>
          </form>
        ))}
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
