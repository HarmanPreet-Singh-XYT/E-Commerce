"use client"
import { useEffect, useState } from 'react';
import { savedCardRemove, savedCardsList } from '@/app/api/savedCards';

interface Card { id: string; brand: string; last4: string; exp_month: number; exp_year: number }
const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' };

/** Cards saved at checkout (kept by Stripe). The customer can only look at them and remove them here; adding happens at checkout. */
export default function SavedCards() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = async () => { const r = await savedCardsList(); if (r.status === 200) setCards(r.data.cards); else setErr('Could not load your saved cards.'); };
  useEffect(() => { void load(); }, []);
  const remove = async (c: Card) => {
    if (!confirm(`Remove the ${BRANDS[c.brand] ?? 'card'} ending ${c.last4}?`)) return;
    setBusy(c.id); setErr(null);
    const r = await savedCardRemove(c.id);
    if (r.status === 200) await load(); else setErr(r.error ?? 'Could not remove that card.');
    setBusy(null);
  };
  if (cards === null && !err) return null;
  return (
    <section aria-label="Saved cards" className="mt-6 rounded-lg border border-gray-200 p-5">
      <h3 className="text-lg font-semibold">Saved cards</h3>
      {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
      {cards && cards.length === 0 && <p className="mt-1 text-sm text-gray-600">No saved cards. At checkout you can choose to save the card you pay with; it is kept by our payment provider, never on our servers.</p>}
      {cards && cards.length > 0 && (
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
          {cards.map(c => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <span>{BRANDS[c.brand] ?? 'Card'} ending <span className="font-mono">{c.last4}</span> <span className="text-gray-500">expires {String(c.exp_month).padStart(2, '0')}/{String(c.exp_year).slice(-2)}</span></span>
              <button type="button" disabled={busy === c.id} onClick={() => remove(c)} className="text-red-700 underline disabled:opacity-50">Remove</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
