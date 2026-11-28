"use client"
import { useState } from 'react';
import { subscribeNewsletter } from '@/app/api/catalog';

/** Footer sign-up box. The server answers the same for new and repeat addresses. */
export default function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ kind: 'busy' });
    const r = await subscribeNewsletter(email.trim());
    if (r.status === 200) { setState({ kind: 'ok', text: r.data?.message ?? 'Thanks for subscribing!' }); setEmail(''); }
    else setState({ kind: 'error', text: r.status === 429 ? 'Too many tries. Please come back a little later.' : r.status === 400 ? 'Please enter a valid email address.' : 'Something went wrong. Please try again.' });
  };
  return (
    <form onSubmit={submit} aria-label="Newsletter" className="flex w-full max-w-md flex-col gap-2 px-4">
      <p className="font-bold tracking-wide text-white">Get news and offers</p>
      <div className="flex gap-2">
        <input type="email" autoComplete="email" required maxLength={128} value={email} onChange={e => setEmail(e.target.value)} aria-label="Email address" placeholder="Your email address"
          className="min-w-0 flex-1 rounded-md border border-silver bg-transparent px-3 py-2 text-sm text-white placeholder:text-footergray" />
        <button disabled={state.kind === 'busy'} className="rounded-md bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-500 disabled:opacity-60">Subscribe</button>
      </div>
      {state.text && <p role={state.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${state.kind === 'error' ? 'text-red-300' : 'text-green-300'}`}>{state.text}</p>}
    </form>
  );
}
