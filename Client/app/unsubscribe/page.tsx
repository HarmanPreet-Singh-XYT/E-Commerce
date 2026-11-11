"use client"
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import unsubscribeHandler from '@/app/api/unsubscribe';
import { unsubscribeNewsletter } from '@/app/api/catalog';

function Unsub() {
  const params = useSearchParams();
  const token = params.get('token');
  const newsletter = params.get('newsletter');
  const [state, setState] = useState<'working' | 'ok' | 'bad'>('working');
  useEffect(() => {
    if (newsletter) { unsubscribeNewsletter(newsletter).then(r => setState(r.status === 200 ? 'ok' : 'bad')); return; }
    if (!token) { setState('bad'); return; }
    unsubscribeHandler(token).then(r => setState(r.status === 200 ? 'ok' : 'bad'));
  }, [token, newsletter]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
        {state === 'working' && <p role="status">One moment&hellip;</p>}
        {state === 'ok' && (<>
          <h1 className="text-xl font-semibold text-gray-900">You&rsquo;re unsubscribed</h1>
          <p role="status" className="mt-2 text-sm text-gray-600">{newsletter ? 'We won’t send you the newsletter any more. You can subscribe again from the footer of any page.' : 'We won’t send you offers or cart reminders any more. You’ll still get emails about your orders. You can change this any time in Account settings.'}</p>
        </>)}
        {state === 'bad' && (<>
          <h1 className="text-xl font-semibold text-gray-900">This link isn&rsquo;t valid</h1>
          <p role="alert" className="mt-2 text-sm text-gray-600">Sign in and switch offers off in Account settings instead.</p>
          <Link href="/account-settings" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Account settings</Link>
        </>)}
      </div>
    </main>
  );
}
export default function Page() { return <Suspense><Unsub /></Suspense>; }
