"use client"
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { resendConfirmationHandler } from '@/app/api/signup';
import { STORE_NAME } from '@/Helpers/store';

function Welcome() {
  const email = useSearchParams().get('email') ?? '';
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true); setMsg(null);
    const r = await resendConfirmationHandler(email);
    setMsg(r.status === 200 ? { kind: 'ok', text: 'A new link is on its way.' } : { kind: 'error', text: r.status === 429 ? 'Too many requests. Please wait a while and try again.' : 'We could not send the email. Please try again later.' });
    setBusy(false);
  };
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-md rounded-xl bg-white p-8 text-center shadow">
        <h1 className="text-2xl font-semibold text-gray-900">Welcome to {STORE_NAME}!</h1>
        <p className="mt-3 text-gray-700">One last step: <strong>confirm your email address</strong>, then sign in.</p>
        <p className="mt-2 text-sm text-gray-600">If {email ? <strong>{email}</strong> : 'that address'} is new to us, we&rsquo;ve sent it a confirmation link. If you already had an account, we&rsquo;ve emailed that instead, so you can just sign in. The link works for 24 hours.</p>
        <p className="mt-2 text-sm text-gray-500">Can&rsquo;t find it? Check your spam folder.</p>
        <div className="mt-6 flex flex-col gap-3">
          <button onClick={resend} disabled={busy || !email} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50">Send the link again</button>
          <Link href="/sign-in" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Go to sign in</Link>
        </div>
        {msg && <p role={msg.kind === 'error' ? 'alert' : 'status'} className={`mt-4 text-sm ${msg.kind === 'error' ? 'text-red-600' : 'text-green-600'}`}>{msg.text}</p>}
      </div>
    </main>
  );
}

export default function Page() {
  return <Suspense><Welcome /></Suspense>;
}
