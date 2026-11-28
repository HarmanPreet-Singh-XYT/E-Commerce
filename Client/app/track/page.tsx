"use client"
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Common from '@/components/CommonPage/Common';
import { lookupGuestOrder } from '@/app/api/storefront';

function Lookup() {
  const router = useRouter();
  const [orderNumber, setOrderNumber] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const n = Number(orderNumber);
    if (!Number.isInteger(n) || n < 1) { setError('Enter the order number from your confirmation email.'); return; }
    setBusy(true);
    const r = await lookupGuestOrder(n, contact.trim());
    setBusy(false);
    if (r.status === 200 && r.data?.token) { router.push(`/track/${r.data.token}`); return; }
    // One message for every failure, so the form cannot be used to discover which orders exist.
    setError('We could not find an order with those details. Check the number and the email or phone you used at checkout.');
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-14">
      <h1 className="text-2xl font-semibold text-gray-900">Track your order</h1>
      <p className="mt-1 text-sm text-gray-600">Enter your order number and the email or phone you used at checkout. Guest orders can be tracked here.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm font-medium text-gray-800">Order number
          <input inputMode="numeric" value={orderNumber} onChange={e => setOrderNumber(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" placeholder="Order number, e.g. 16176577" required />
        </label>
        <label className="block text-sm font-medium text-gray-800">Email or phone
          <input autoComplete="email" value={contact} onChange={e => setContact(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" placeholder="you@example.com" required />
        </label>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">{busy ? 'Looking…' : 'Find my order'}</button>
      </form>
      <p className="mt-6 text-sm text-gray-500">Ordered with an account? <Link href="/sign-in" className="font-medium text-primary-700 hover:underline">Sign in</Link> and open My orders. Have the link from your email? It opens the order directly.</p>
    </div>
  );
}

export default function Page() {
  return <Common Component={Lookup} />;
}
