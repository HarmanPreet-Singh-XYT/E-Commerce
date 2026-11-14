"use client"
import { useState } from 'react';
import { submitQuote } from '@/app/api/storefront';

/** The “price on request” form: no price is shown, the store answers with an offer by email. */
export default function RequestQuote({ productId, suggestedQty = 1 }: { productId: number; suggestedQty?: number }) {
  const [email, setEmail] = useState('');
  const [quantity, setQuantity] = useState(suggestedQty);
  const [message, setMessage] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ kind: 'busy' });
    const r = await submitQuote({ productid: productId, quantity, email: email.trim(), message: message.trim() || undefined });
    if (r.status === 201) { setState({ kind: 'ok', text: r.data?.message ?? 'Your request has been sent.' }); setMessage(''); }
    else setState({ kind: 'error', text: r.error ?? (r.status === 429 ? 'Too many requests. Please try again later.' : 'Could not send your request.') });
  };

  if (state.kind === 'ok') {
    return <p role="status" className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">{state.text}</p>;
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-primary-200 bg-primary-50/40 p-4">
      <p className="text-sm font-medium text-gray-900">Price on request</p>
      <p className="text-xs text-gray-600">Tell us how many you need and we will email you a price.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-800">Email
          <input required type="email" maxLength={128} autoComplete="email" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" value={email} onChange={e => setEmail(e.target.value)} />
        </label>
        <label className="text-sm text-gray-800">Quantity
          <input required type="number" min={1} max={99} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" value={quantity} onChange={e => setQuantity(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} />
        </label>
      </div>
      <label className="block text-sm text-gray-800">Message (optional)
        <textarea rows={2} maxLength={2000} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-600 focus:outline-hidden focus:ring-1 focus:ring-primary-600" value={message} onChange={e => setMessage(e.target.value)} placeholder="Anything we should know?" />
      </label>
      {state.kind === 'error' && <p role="alert" className="text-sm text-red-600">{state.text}</p>}
      <button disabled={state.kind === 'busy'} className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">
        {state.kind === 'busy' ? 'Sending…' : 'Request a quote'}
      </button>
    </form>
  );
}
