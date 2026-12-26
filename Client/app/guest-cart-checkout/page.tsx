"use client"
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import GuestForm from '@/components/Checkout/GuestForm';
import { clearGuestCart, loadGuestCart, toApiItems, type GuestCartLine } from '@/Helpers/guestCart';
import { money } from '@/components/Admin/format';

export default function GuestCartCheckout() {
  const router = useRouter();
  const [lines, setLines] = useState<GuestCartLine[] | null>(null);
  useEffect(() => { setLines(loadGuestCart()); }, []);

  if (lines === null) return <main className="min-h-screen bg-gray-50" />;
  if (lines.length === 0) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
          <h1 className="text-xl font-semibold text-gray-900">Your cart is empty</h1>
          <p className="mt-2 text-sm text-gray-600">Add something to your cart first.</p>
          <Link href="/" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Keep shopping</Link>
        </div>
      </main>
    );
  }
  const subtotal = lines.reduce((s, l) => s + l.productPrice * l.quantity, 0);
  return (
    <>
      <GuestForm
        heading="Checkout as a guest"
        items={toApiItems(lines)}
        onDone={() => { clearGuestCart(); router.push('/cart-checkout'); }}
        signInNext={() => '/cart-checkout'}
      />
      <aside aria-label="Your cart" className="mx-auto -mt-6 mb-10 max-w-xl px-4">
        <div className="rounded-xl bg-white p-6 text-sm shadow">
          <h2 className="font-semibold text-gray-900">Your cart ({lines.reduce((n, l) => n + l.quantity, 0)} items)</h2>
          <ul className="mt-3 divide-y divide-gray-100">
            {lines.map(l => (
              <li key={l.cartItemID} className="flex justify-between gap-3 py-2">
                <span>{l.productName} <span className="text-gray-500">&times; {l.quantity}</span>
                  {(l.productColor !== 'Default' || l.productSize !== 'Default') && <span className="block text-xs text-gray-500">{[l.productColor, l.productSize].filter(x => x && x !== 'Default').join(' / ')}</span>}</span>
                <span>{money(l.productPrice * l.quantity)}</span>              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t pt-3 font-semibold"><span>Subtotal</span><span>{money(subtotal)}</span></p>
          <p className="mt-1 text-xs text-gray-500">Shipping and taxes are calculated at the next step.</p>
        </div>
      </aside>
    </>
  );
}
