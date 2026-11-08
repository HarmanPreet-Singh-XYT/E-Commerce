"use client"
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import verifyEmailHandler from '@/app/api/verifyEmail';

function Verify() {
  const token = useSearchParams().get('token');
  const [state, setState] = useState<'working' | 'ok' | 'bad'>('working');

  useEffect(() => {
    if (!token) { setState('bad'); return; }
    verifyEmailHandler(token).then(r => setState(r.status === 200 ? 'ok' : 'bad'));
  }, [token]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
        {state === 'working' && <p role="status">Confirming your email&hellip;</p>}
        {state === 'ok' && (<>
          <h1 className="text-xl font-semibold text-gray-900">Email confirmed</h1>
          <p role="status" className="mt-2 text-sm text-gray-600">Thanks! You can now place orders.</p>
          <Link href="/" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Continue shopping</Link>
        </>)}
        {state === 'bad' && (<>
          <h1 className="text-xl font-semibold text-gray-900">This link isn&rsquo;t valid</h1>
          <p role="alert" className="mt-2 text-sm text-gray-600">It may have expired or already been used. Sign in and request a new one from your account settings.</p>
          <Link href="/account-settings" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Account settings</Link>
        </>)}
      </div>
    </main>
  );
}

export default function Page() {
  return <Suspense><Verify /></Suspense>;
}
