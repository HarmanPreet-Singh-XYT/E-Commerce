"use client"
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Common from '@/components/CommonPage/Common';
import { confirmNewsletter } from '@/app/api/storefront';

function Confirm() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');
  const [message, setMessage] = useState('Confirming your subscription…');

  useEffect(() => {
    if (!token) { setState('error'); setMessage('This confirmation link is missing its token.'); return; }
    let live = true;
    confirmNewsletter(token).then(r => {
      if (!live) return;
      if (r.status === 200) { setState('ok'); setMessage(r.data?.message ?? 'Your subscription is confirmed.'); }
      else { setState('error'); setMessage(r.error ?? 'This link has expired or has already been used.'); }
    });
    return () => { live = false; };
  }, [token]);

  return (
    <main className="mx-auto w-full max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">{state === 'ok' ? 'You are subscribed' : state === 'error' ? 'Could not confirm' : 'One moment'}</h1>
      <p role={state === 'error' ? 'alert' : 'status'} className={`mt-3 text-sm ${state === 'error' ? 'text-red-700' : 'text-gray-600'}`}>{message}</p>
      <Link href="/" className="mt-6 inline-block rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Continue shopping</Link>
    </main>
  );
}

export default function Page() {
  return <Common Component={() => <Suspense fallback={<main className="p-10 text-center text-sm text-gray-500">Loading…</main>}><Confirm/></Suspense>} />;
}
