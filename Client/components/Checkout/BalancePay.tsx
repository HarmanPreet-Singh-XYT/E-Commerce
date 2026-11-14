"use client"
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { startBalancePayment, confirmBalancePayment } from '@/app/api/preorder';

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY as string);

function PayForm({ orderID, onDone }: { orderID: number; onDone: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true); setError(null);
    const { error, paymentIntent } = await stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: window.location.href } });
    if (error) { setError(error.message ?? 'The payment did not go through.'); setBusy(false); return; }
    if (!paymentIntent || paymentIntent.status !== 'succeeded') { setError('The payment is still processing. Refresh in a moment.'); setBusy(false); return; }
    const r = await confirmBalancePayment(orderID, paymentIntent.id);
    if (r.status === 200) { onDone(); return; }
    setError(r.error ?? 'Could not record the payment. Refresh in a moment.');
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <PaymentElement />
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button disabled={busy || !stripe || !elements} className="w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">{busy ? 'Paying…' : 'Pay balance'}</button>
    </form>
  );
}

export default function BalancePay({ orderID }: { orderID: number }) {
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    startBalancePayment(orderID).then(r => {
      if (!live) return;
      if (r.status === 200 && r.data?.clientSecret) { setClientSecret(r.data.clientSecret); setAmount(Number(r.data.amount)); }
      else setError(r.status === 401 ? 'Please sign in to pay this balance.' : r.error ?? 'Could not start the payment.');
    });
    return () => { live = false; };
  }, [orderID]);

  if (done) return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">Balance paid</h1>
      <p className="mt-2 text-sm text-gray-600">Thank you. Your pre-order balance is settled and the order can be fulfilled.</p>
      <Link href="/orders" className="mt-6 inline-block rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white">My orders</Link>
    </main>
  );
  if (error) return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">Could not pay the balance</h1>
      <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>
      <Link href="/orders" className="mt-6 inline-block rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white">My orders</Link>
    </main>
  );
  return (
    <main className="mx-auto max-w-md px-4 py-14">
      <h1 className="text-2xl font-semibold text-gray-900">Pre-order balance</h1>
      <p className="mt-1 text-sm text-gray-600">Order #{orderID}{amount !== null ? ` · ${amount.toFixed(2)} due` : ''}</p>
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
        {!clientSecret ? <p className="text-sm text-gray-500">Preparing the payment…</p> : (
          <Elements stripe={stripePromise} options={{ clientSecret }}>
            <PayForm orderID={orderID} onDone={() => setDone(true)} />
          </Elements>
        )}
      </div>
    </main>
  );
}
