"use client"
import { useEffect, useState } from 'react'
import { emailStatusHandler, resendVerificationHandler } from '@/app/api/userUpdate'
import { useApp } from '@/Helpers/AccountDialog'

/** A slim bar, on every storefront page, for signed-in customers who haven't confirmed their email (they can't order until they do). */
const VerifyBanner = () => {
  const { appState } = useApp();
  const [unverified, setUnverified] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!appState.loggedIn) { setUnverified(false); return; }
    emailStatusHandler().then(r => setUnverified(r.status === 200 && !r.verified));
  }, [appState.loggedIn]);

  if (!unverified) return null;
  const resend = async () => {
    setBusy(true);
    const r = await resendVerificationHandler();
    setNote(r.status === 200 ? 'Sent! Check your inbox.' : r.status === 429 ? 'Please wait a while before asking again.' : 'Could not send. Try again later.');
    setBusy(false);
  };
  return (
    <div role="status" className="w-full bg-amber-50 border-b border-amber-300 px-4 py-2 text-center text-sm text-amber-900">
      Please confirm your email address to place orders.{' '}
      {note ?? <button onClick={resend} disabled={busy} className="font-semibold underline disabled:opacity-50">Resend the link</button>}
    </div>
  );
};

export default VerifyBanner;
