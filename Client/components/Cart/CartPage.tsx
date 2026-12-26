"use client"
import Link from 'next/link';
import { imgProps } from '@/Helpers/images';
import { useAppSelector } from '@/app/hooks';
import { useApp } from '@/Helpers/AccountDialog';
import { useMenu } from '@/Helpers/MenuContext';
import { money } from '@/components/Admin/format';

/** The cart as a page (the drawer stays the place to change quantities). */
export default function CartPage() {
  const cart = useAppSelector(state => state.cartWishlist.cart);
  const { appState } = useApp();
  const { toggleCart } = useMenu();
  const subtotal = cart.reduce((n, c) => n + c.quantity * c.productPrice, 0);
  return (
    <div className="mx-auto w-[90%] max-w-4xl py-10">
      <h1 className="text-3xl font-semibold text-gray-900">Shopping cart</h1>
      {cart.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-base font-medium text-gray-900">Your cart is empty</p>
          <p className="mt-1 text-sm text-gray-500">Items you add will show up here.</p>
          <Link href="/" className="mt-4 inline-block font-medium text-primary-700 hover:underline">Start shopping &rarr;</Link>
        </div>
      ) : (
        <>
          <ul role="list" className="mt-6 divide-y divide-gray-200 border-y border-gray-200">
            {cart.map(item => (
              <li key={item.cartItemID} className="flex gap-4 py-5">
                <img {...imgProps(item.productImg, '96px')} alt={item.productAlt} className="h-24 w-24 shrink-0 rounded-md border border-gray-200 object-cover" />
                <div className="flex flex-1 flex-col justify-between sm:flex-row">
                  <div>
                    <Link href={`/product/${item.productID}`} className="font-medium text-gray-900 hover:underline">{item.productName}</Link>
                    <p className="mt-1 text-sm text-gray-500">{[item.productColor, item.productSize].filter(x => x && x !== 'Default').join(' / ')}</p>
                    <p className="mt-1 text-sm text-gray-500">Qty {item.quantity}</p>
                  </div>
                  <p className="font-medium text-gray-900">{money(item.productPrice * item.quantity)}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col items-end gap-3">
            <p className="text-lg font-medium text-gray-900">Subtotal {money(subtotal)}</p>
            <p className="text-sm text-gray-500">Shipping and taxes are worked out at checkout.</p>
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={toggleCart} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-50">Change quantities</button>
              {appState.loggedIn ? (
                <Link href="/cart-checkout" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Checkout</Link>
              ) : (
                <>
                  <Link href="/guest-cart-checkout" className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700">Checkout as guest</Link>
                  <Link href="/sign-in?next=/cart-checkout" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-50">Log in to checkout</Link>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
