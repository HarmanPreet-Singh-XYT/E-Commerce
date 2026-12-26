"use client"
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { deleteAccountHandler, sendDeletionCodeHandler, emailStatusHandler, exportMyDataHandler, resendVerificationHandler, setPromotionalHandler } from '@/app/api/userUpdate'

/** Email confirmation status, "download my data" and "delete my account". */
const AccountPrivacy = () => {
  const router = useRouter();
  const [verified, setVerified] = useState<boolean | null>(null);
  const [promo, setPromo] = useState<boolean | null>(null);
  const [useCode, setUseCode] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { emailStatusHandler().then(r => { if (r.status === 200) { setVerified(!!r.verified); setPromo(!!r.promotional); } }); }, []);

  const resend = async () => {
    setBusy(true); setMsg(null);
    const r = await resendVerificationHandler();
    setMsg(r.status === 200 ? { kind: 'ok', text: 'We sent you a new confirmation link.' } : { kind: 'error', text: r.status === 429 ? 'Too many requests. Please try again in a while.' : 'Could not send the email.' });
    setBusy(false);
  };
  const download = async () => {
    setBusy(true); setMsg(null);
    const r = await exportMyDataHandler();
    if (r.status === 200 && r.json) {
      const url = URL.createObjectURL(new Blob([r.json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'my-data.json'; a.click();
      URL.revokeObjectURL(url);
      setMsg({ kind: 'ok', text: 'Your data was downloaded.' });
    } else setMsg({ kind: 'error', text: 'Could not export your data.' });
    setBusy(false);
  };
  const sendCode = async () => {
    setBusy(true); setMsg(null);
    const r = await sendDeletionCodeHandler();
    if (r.status === 200) { setUseCode(true); setPassword(''); setMsg({ kind: 'ok', text: 'We emailed you a 6-digit code. It works for 5 minutes.' }); }
    else setMsg({ kind: 'error', text: r.status === 429 ? 'Too many requests. Please try again in a while.' : 'Could not send the code.' });
    setBusy(false);
  };
  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await deleteAccountHandler(password, useCode ? 'otp' : 'password', totpCode);
    if (r.status === 200) { router.push('/signed-out'); return; }
    setMsg({ kind: 'error', text: (r as any).data?.error ?? 'Could not delete your account.' });
    setBusy(false);
  };

  return (
    <div className="p-6 w-full sm:w-[600px] min-w-[360px] max-w-[600px] flex flex-col gap-6">
      {verified === false && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-medium">Please confirm your email address.</p>
          <p className="mt-1 text-gray-700">You can&rsquo;t place orders until you do. Check your inbox for our link.</p>
          <button disabled={busy} onClick={resend} className="mt-3 rounded-lg border border-gray-400 px-4 py-1.5 hover:bg-white disabled:opacity-50">Send a new link</button>
        </div>
      )}
      {promo !== null && (
        <div>
          <h1 className="text-xl font-semibold mb-2 border-b-[1px] pb-2">Email preferences</h1>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={promo} onChange={async e => {
              const wanted = e.target.checked;
              setPromo(wanted); setMsg(null); // show the change at once, undo it if saving fails
              const r = await setPromotionalHandler(wanted);
              if (r.status === 200) setMsg({ kind: 'ok', text: wanted ? 'You will receive offers and cart reminders.' : 'You will no longer receive offers or cart reminders.' });
              else { setPromo(!wanted); setMsg({ kind: 'error', text: 'Could not save your preference.' }); }
            }} />
            <span>Send me offers and reminders about items I left in my cart.<span className="block text-gray-500">Order and shipping emails are always sent.</span></span>
          </label>
        </div>
      )}
      <div>
        <h1 className="text-xl font-semibold mb-2 border-b-[1px] pb-2">Your data</h1>
        <p className="text-sm text-gray-600 mb-3">Download a copy of everything we hold about you (profile, addresses, orders, reviews, wishlist).</p>
        <button disabled={busy} onClick={download} className="btn-outline disabled:opacity-50">Download my data</button>
      </div>
      <div>
        <h1 className="text-xl font-semibold mb-2 border-b-[1px] pb-2 text-red-700">Delete account</h1>
        <p className="text-sm text-gray-600 mb-3">This permanently erases your personal details, addresses, cart and wishlist. Past orders are kept in anonymised form for accounting. This can&rsquo;t be undone.</p>
        {!confirming
          ? <button onClick={() => setConfirming(true)} className="border-[1.5px] border-red-500 text-red-600 hover:bg-red-600 hover:text-white transition-colors duration-300 py-2 px-6 rounded-xl">Delete my account</button>
          : <form onSubmit={remove} className="flex flex-col gap-3 max-w-sm">
              <label htmlFor="delete-password" className="text-sm font-medium">{useCode ? 'Enter the 6-digit code we emailed you' : 'Enter your password to confirm'}</label>
              <input id="delete-password" required type={useCode ? 'text' : 'password'} inputMode={useCode ? 'numeric' : undefined} autoComplete={useCode ? 'one-time-code' : 'current-password'} maxLength={useCode ? 6 : 128} value={password} onChange={e => setPassword(e.target.value)} className="border rounded-lg p-2" />
              <label htmlFor="delete-totp" className="text-sm font-medium">Authenticator code (if two-step sign-in is on)</label>
              <input id="delete-totp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={20} placeholder="6-digit code or recovery code" value={totpCode} onChange={e => setTotpCode(e.target.value)} className="border rounded-lg p-2" />
              {!useCode && <button type="button" disabled={busy} onClick={sendCode} className="text-left text-sm underline disabled:opacity-50">Signed up with Google, or no password? Email me a code instead</button>}
              <div className="flex gap-3">
                <button disabled={busy || !password} className="bg-red-600 text-white py-2 px-6 rounded-xl disabled:opacity-50">Permanently delete</button>
                <button type="button" onClick={() => { setConfirming(false); setPassword(''); setUseCode(false); }} className="py-2 px-6 rounded-xl border-[1.5px]">Cancel</button>
              </div>
            </form>}
      </div>
      {msg && <p role={msg.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${msg.kind === 'error' ? 'text-red-600' : 'text-green-600'}`}>{msg.text}</p>}
    </div>
  );
};

export default AccountPrivacy;
