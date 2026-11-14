"use client"
import { Suspense, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Common from '@/components/CommonPage/Common';
import { decideQuote } from '@/app/api/storefront';

function QuoteDecision() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const suggested = params.get('action') === 'decline' ? 'decline' : 'accept';
  const quoteid = Number(id);
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'error'; text?: string; decision?: string }>({ kind: 'idle' });

  const decide = async (decision: 'accept' | 'decline') => {
    setState({ kind: 'busy' });
    const r = await decideQuote(quoteid, token, decision);
    if (r.status === 200) setState({ kind: 'ok', decision, text: decision === 'accept' ? 'Thank you — the store will contact you to arrange payment and delivery.' : 'Thank you for letting us know.' });
    else setState({ kind: 'error', text: r.error ?? 'This offer link is no longer valid.' });
  };

  if (!Number.isInteger(quoteid) || !token) return <main className="mx-auto max-w-md px-4 py-16 text-center"><h1 className="text-xl font-semibold">This link is not valid</h1><p className="mt-2 text-sm text-gray-600">Contact the store and we can send another offer.</p></main>;
  if (state.kind === 'ok') return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">{state.decision === 'accept' ? 'Offer accepted' : 'Offer declined'}</h1>
      <p className="mt-2 text-sm text-gray-600">{state.text}</p>
      <Link href="/" className="mt-6 inline-block rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white">Continue shopping</Link>
    </main>
  );
  return (
    <main className="mx-auto max-w-md px-4 py-14">
      <h1 className="text-2xl font-semibold text-gray-900">Your quote offer</h1>
      <p className="mt-2 text-sm text-gray-600">Please confirm whether you would like to accept the price the store sent you.</p>
      {state.kind === 'error' && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.text}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        <button disabled={state.kind === 'busy'} onClick={() => decide('accept')} className={`rounded-lg px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 ${suggested === 'accept' ? 'bg-primary-600 hover:bg-primary-700' : 'bg-primary-600 hover:bg-primary-700'}`}>Accept offer</button>
        <button disabled={state.kind === 'busy'} onClick={() => decide('decline')} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">Decline</button>
      </div>
    </main>
  );
}

export default function Page() {
  return <Common Component={() => <Suspense fallback={<main className="p-10 text-center text-sm text-gray-500">Loading…</main>}><QuoteDecision /></Suspense>} />;
}
