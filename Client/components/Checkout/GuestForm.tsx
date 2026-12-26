"use client"
import Link from 'next/link';
import { useState } from 'react';
import { guestStartHandler, type GuestForm as GuestFormData } from '@/app/api/guest';

const input = 'block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600';

/** Collects contact + delivery details and starts an isolated guest session (optionally carrying a browser-held cart). */
export default function GuestForm({ items, onDone, signInNext, heading = 'Checkout as a guest' }: { items?: GuestFormData['items']; onDone: () => void; signInNext?: () => string; heading?: string }) {
  const [f, setF] = useState({ email: '', email2: '', name: '', phone: '', line1: '', line2: '', city: '', state: '', country: '', postalcode: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const mismatch = f.email2 !== '' && f.email.trim().toLowerCase() !== f.email2.trim().toLowerCase();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    setBusy(true); setError(null);
    const r = await guestStartHandler({
      ...(items ? { items } : {}),
      email: f.email.trim(), name: f.name.trim(), phone: f.phone.trim(),
      address: { line1: f.line1.trim(), line2: f.line2.trim() || undefined, city: f.city.trim(), state: f.state.trim(), country: f.country.trim(), postalcode: f.postalcode.trim() },
    });
    if (r.status === 200) { onDone(); return; }
    setError(r.status === 429 ? 'Too many attempts. Please try again in a little while.' : (r as any).data?.error ?? 'Something went wrong. Please try again.');
    setBusy(false);
  };

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-xl rounded-xl bg-white p-8 shadow">
        <h1 className="text-2xl font-semibold text-gray-900">{heading}</h1>
        <p className="mt-1 text-sm text-gray-600">No account needed. We&rsquo;ll email your receipt and a link to track your order.</p>
        <p className="mt-1 text-sm text-gray-600">Already have an account? <Link className="font-medium text-primary-700 hover:underline" href="/sign-in" onClick={(e) => { if (signInNext) { e.preventDefault(); window.location.href = `/sign-in?next=${encodeURIComponent(signInNext())}`; } }}>Sign in</Link></p>

        <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-gray-900 sm:col-span-2">Full name<input required minLength={2} maxLength={64} autoComplete="name" className={`${input} mt-1`} value={f.name} onChange={set('name')} /></label>
          <label className="text-sm font-medium text-gray-900">Email<input required type="email" maxLength={128} autoComplete="email" className={`${input} mt-1`} value={f.email} onChange={set('email')} /></label>
          <label className="text-sm font-medium text-gray-900">Confirm email<input required type="email" maxLength={128} autoComplete="off" className={`${input} mt-1`} value={f.email2} onChange={set('email2')} aria-invalid={mismatch} />
            {mismatch && <span role="alert" className="mt-1 block text-xs text-red-600">The emails don&rsquo;t match.</span>}</label>
          <label className="text-sm font-medium text-gray-900 sm:col-span-2">Phone<input required type="tel" inputMode="tel" pattern="\+?[0-9][0-9 ()\-]{5,18}[0-9]" title="7-15 digits, an optional leading +" maxLength={20} autoComplete="tel" className={`${input} mt-1`} value={f.phone} onChange={set('phone')} /></label>
          <label className="text-sm font-medium text-gray-900 sm:col-span-2">Address<input required minLength={2} maxLength={128} autoComplete="address-line1" className={`${input} mt-1`} value={f.line1} onChange={set('line1')} /></label>
          <label className="text-sm font-medium text-gray-900 sm:col-span-2">Apartment, suite, etc. (optional)<input maxLength={128} autoComplete="address-line2" className={`${input} mt-1`} value={f.line2} onChange={set('line2')} /></label>
          <label className="text-sm font-medium text-gray-900">City<input required minLength={2} maxLength={60} autoComplete="address-level2" className={`${input} mt-1`} value={f.city} onChange={set('city')} /></label>
          <label className="text-sm font-medium text-gray-900">State<input required minLength={2} maxLength={16} autoComplete="address-level1" className={`${input} mt-1`} value={f.state} onChange={set('state')} /></label>
          <label className="text-sm font-medium text-gray-900">Country<input required minLength={2} maxLength={56} autoComplete="country-name" className={`${input} mt-1`} value={f.country} onChange={set('country')} /></label>
          <label className="text-sm font-medium text-gray-900">Postal code<input required minLength={3} maxLength={8} autoComplete="postal-code" className={`${input} mt-1`} value={f.postalcode} onChange={set('postalcode')} /></label>
          {error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p>}
          <button disabled={busy || mismatch} className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50 sm:col-span-2">{busy ? 'One moment…' : 'Continue to payment'}</button>
        </form>
      </div>
    </main>
  );
}
