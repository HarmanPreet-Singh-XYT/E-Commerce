"use client"
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { guestOrderAction } from '@/app/api/guest';

/** Cancel (before shipping) or request a return (after delivery) for a guest order. */
export default function GuestOrderActions({ token, status }: { token: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const canCancel = ['Confirmed', 'Processing'].includes(status);
  const canReturn = status === 'Delivered';
  if (!canCancel && !canReturn) return null;

  async function run(action: 'cancel' | 'return') {
    if (action === 'cancel' && !window.confirm('Cancel this order? Any card payment will be refunded.')) return;
    setBusy(true);
    setMessage(null);
    const r = await guestOrderAction(token, action, reason);
    setBusy(false);
    if (r.status === 200) {
      setMessage({ ok: true, text: action === 'cancel' ? 'Your order has been cancelled.' : 'Return requested. We will email you with next steps.' });
      router.refresh();
    } else {
      setMessage({ ok: false, text: r.data?.error ?? 'We could not do that. Please try again.' });
    }
  }

  return (
    <div className="space-y-2 border-t pt-4">
      {canCancel && (
        <button type="button" disabled={busy} onClick={() => run('cancel')} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
          {busy ? 'Working...' : 'Cancel order'}
        </button>
      )}
      {canReturn && (
        <>
          <label htmlFor="return-reason" className="block text-sm font-medium text-gray-900">Why are you returning it?</label>
          <textarea id="return-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-lg border border-gray-300 p-2 text-sm" />
          <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => run('return')} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
            {busy ? 'Working...' : 'Request a return'}
          </button>
        </>
      )}
      {message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-green-600' : 'text-red-600'}`}>{message.text}</p>}
    </div>
  );
}
