import type { Metadata } from 'next';
import Link from 'next/link';
import { STORE_NAME } from '@/Helpers/store';

export const metadata: Metadata = { title: 'Frequently asked questions', description: `Answers about ordering, delivery, payment, returns and your account at ${STORE_NAME}.` };

const FAQS: { section: string; items: { q: string; a: React.ReactNode }[] }[] = [
  { section: 'Ordering', items: [
    { q: 'Do I need an account to buy?', a: <>No. You can <strong>check out as a guest</strong>: add items to your cart, then enter your details at checkout. We email your receipt and a link to follow the order. An account just saves your addresses and order history.</> },
    { q: 'Why do I have to confirm my email?', a: 'New accounts must confirm their email address before placing an order, so receipts and shipping updates reach the right inbox. Look for our message right after you sign up, or request a new link from Account settings.' },
    { q: 'Can I change or cancel an order?', a: <>You can cancel an order yourself from its page until it has shipped. Any card payment is refunded in full automatically. After it ships, you can <Link className="text-primary-700 underline" href="/policy/refund&cancellation">return it</Link> once it arrives.</> },
    { q: 'What if an item sells out while I am checking out?', a: 'Stock is reserved at the moment your order is placed. If the last unit goes to someone else first, we tell you straight away and you are never charged; a payment that has already gone through is refunded automatically.' },
  ] },
  { section: 'Delivery', items: [
    { q: 'How much is shipping?', a: 'Shipping depends on where you live and is shown before you pay. Some destinations ship free above a minimum order value. The exact cost appears in your order summary at checkout.' },
    { q: 'How do I track my order?', a: 'Open the order in your account to see its progress and, once shipped, the carrier and tracking number with a link to the carrier’s page. Guests can use the tracking link in their confirmation email.' },
  ] },
  { section: 'Payment', items: [
    { q: 'Which payment methods can I use?', a: 'Pay online by card (processed securely by Stripe; we never see or store your card number) or choose payment on delivery, which adds a small handling fee shown at checkout.' },
    { q: 'How do coupon codes work?', a: 'Enter your code on the checkout page and press Apply. The discount is shown immediately. Most codes can be used once per customer and have a minimum order value or an expiry date.' },
  ] },
  { section: 'Returns & refunds', items: [
    { q: 'How do I return something?', a: 'Go to the delivered order, choose Return items, and tell us why. We email you when the request is reviewed. Once the item is back with us we refund the order.' },
    { q: 'When will I get my refund?', a: 'Card refunds are issued as soon as we approve them and usually appear on your statement within 5–10 business days, depending on your bank.' },
  ] },
  { section: 'Your account & privacy', items: [
    { q: 'I forgot my password.', a: <>Use <Link className="text-primary-700 underline" href="/forgot-password">Forgot password</Link>. We email a one-time code that works for 5 minutes. Resetting signs you out everywhere.</> },
    { q: 'Can I download or delete my data?', a: 'Yes, both are in Account settings. You can download everything we hold about you, or delete your account. Order records are kept in anonymised form where the law requires us to.' },
    { q: 'How do I stop receiving offers?', a: 'Every offer email has a one-click unsubscribe link, and you can switch offers and cart reminders off any time in Account settings. Order and shipping emails always continue, since they are about your purchases.' },
  ] },
];

export default function Faq() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <p><Link href="/" className="text-sm text-gray-500 hover:underline">&larr; Back to the store</Link></p>
      <h1 className="mt-4 text-3xl font-bold text-gray-900">Frequently asked questions</h1>
      {FAQS.map(sec => (
        <section key={sec.section} className="mt-8">
          <h2 className="mb-3 text-xl font-semibold text-gray-900">{sec.section}</h2>
          <div className="divide-y divide-gray-200 rounded-xl border border-gray-200">
            {sec.items.map(it => (
              <details key={it.q} className="group p-4">
                <summary className="cursor-pointer list-none font-medium text-gray-900 marker:hidden">{it.q}</summary>
                <div className="mt-2 text-sm leading-6 text-gray-600">{it.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
      <p className="mt-10 text-sm text-gray-600">Still stuck? <Link href="/contact" className="text-primary-700 underline">Contact us</Link>.</p>
    </main>
  );
}
