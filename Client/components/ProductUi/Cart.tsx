import { imgProps } from '@/Helpers/images';
import { convertOnce, displayCtx, formatCtx, presentLines } from '@/Helpers/presentment';
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from '@headlessui/react'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { useMenu } from '@/Helpers/MenuContext';
import { useAppSelector,useAppDispatch } from '@/app/hooks';
import { removeCartLine, setCart } from '@/features/UIUpdates/CartWishlist';
import { cartDeleteHandler } from '@/app/api/itemLists';
import { useApp } from '@/Helpers/AccountDialog';
import { useState } from 'react';
import Loading from '../Loading';
import Link from 'next/link';
import { cartQuantityHandler } from '@/app/api/userUpdate';
import { money } from '@/components/Admin/format';
import FreeShippingProgress from './FreeShippingProgress';

// Same per-line limit as the product page.
const MAX_PER_ORDER = 9;
export default function Cart() {
  const { appState } = useApp();
  const [loading, setloading] = useState(false);
  const [note, setNote] = useState<string|null>(null);
  const isLogged = appState.loggedIn;
  const cartlist = useAppSelector((state) => state.cartWishlist.cart);
  const defaultAccount = useAppSelector((state) => state.userState.defaultAccount)
  const dispatch = useAppDispatch();
  const { menu,toggleCart } = useMenu();
  let total = cartlist.reduce((previousValue, currentValue) => {
    return previousValue + currentValue.quantity * currentValue.productPrice;
  }, 0);
  // The subtotal is converted once; each line's total is shared out so the lines add up to it exactly.
  const ctx = displayCtx();
  const shownSubtotal = convertOnce(total, ctx);
  const lineTotals = ctx ? presentLines(cartlist.map(c => c.quantity * c.productPrice), shownSubtotal, ctx) : null;
  async function removeItem(cartItemID:number,productID:number){
    setloading(true);
    setNote(null);
    if(isLogged){
      const r = await cartDeleteHandler({userID:defaultAccount.userID,cartItemID});
      if(r.status !== 200){ setNote('We could not remove that item. Please try again.'); setloading(false); return; }
    }
    dispatch(removeCartLine(cartItemID));
    setloading(false);
  }
  const changeValue = async (action:'increase'|'decrease',cartitemID:number,selectedQuantity:number,productID:number)=>{
    setNote(null);
    if(action==='increase' && selectedQuantity >= MAX_PER_ORDER){ setNote(`You can order up to ${MAX_PER_ORDER} of an item at a time.`); return; }
    if(action==='decrease' && selectedQuantity <= 1) return;
    setloading(true);
    if(isLogged){
      const r:any = await cartQuantityHandler(cartitemID,productID,defaultAccount.userID,action==='increase'?'increment':'decrement');
      if(r.status !== 200){
        setNote(r.data?.error ?? 'We could not update the quantity. Please try again.');
        setloading(false);
        return;
      }
    }
    const next = selectedQuantity + (action==='increase' ? 1 : -1);
    dispatch(setCart(cartlist.map((each)=>each.cartItemID===cartitemID ? {...each,quantity:next} : each)));
    setloading(false);
  }
  return (
    <Transition show={menu.cart}>
      <Dialog className="relative z-50" onClose={toggleCart}>
        <TransitionChild
          enter="ease-in-out duration-500"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in-out duration-500"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-500/75 transition-opacity" />
        </TransitionChild>

        <div className="fixed inset-0 overflow-hidden">
          <div className="absolute inset-0 overflow-hidden">
            <div className="pointer-events-none fixed inset-y-0 right-0 flex w-full max-w-full justify-end pl-10">
              <TransitionChild
                enter="transform transition ease-in-out duration-500 sm:duration-700"
                enterFrom="translate-x-full"
                enterTo="translate-x-0"
                leave="transform transition ease-in-out duration-500 sm:duration-700"
                leaveFrom="translate-x-0"
                leaveTo="translate-x-full"
              >
                <DialogPanel className="pointer-events-auto w-full max-w-md">
                  <div className="flex h-full flex-col overflow-y-scroll bg-white shadow-xl">
                    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                      <div className="flex items-start justify-between">
                        <DialogTitle className="text-lg font-medium text-gray-900">Shopping cart</DialogTitle>
                        <div className="ml-3 flex h-7 items-center">
                          <button
                            type="button"
                            className="relative -m-2 p-2 text-gray-400 hover:text-gray-500"
                            onClick={toggleCart}
                          >
                            <span className="absolute -inset-0.5" />
                            <span className="sr-only">Close panel</span>
                            <XMarkIcon className="h-6 w-6" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-8">
                        <div className="flow-root relative">
                          {loading && <div className='absolute left-0 right-0 top-full z-50'><Loading/></div>}
                          {cartlist.length === 0 && (
                            <div className="py-16 text-center">
                              <p className="text-base font-medium text-gray-900">Your cart is empty</p>
                              <p className="mt-1 text-sm text-gray-500">Items you add will show up here.</p>
                              <button type="button" onClick={toggleCart} className="mt-4 font-medium text-primary-600 hover:text-primary-500">Start shopping<span aria-hidden="true"> &rarr;</span></button>
                            </div>
                          )}
                          <ul role="list" className="-my-6 divide-y divide-gray-200">
                            {cartlist.map((product) => (
                              <li key={product.cartItemID} className="flex py-6">
                                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md border border-gray-200">
                                  <img
                                    {...imgProps(product.productImg, '96px')}
                                    alt={product.productAlt}
                                    className="h-full w-full object-cover object-center"
                                  />
                                </div>

                                <div className="ml-4 flex flex-1 flex-col">
                                  <div>
                                    <div className="flex justify-between text-base font-medium text-gray-900">
                                      <h3>
                                        <a href={`/product/${product.productID}`}>{product.productName}</a>
                                      </h3>
                                      <p className="ml-4">{lineTotals ? formatCtx(lineTotals[cartlist.indexOf(product)], ctx) : money(product.productPrice * product.quantity)}</p>
                                    </div>
                                    <p className="mt-1 text-sm text-gray-500">{[product.productColor, product.productSize].filter(x => x && x !== 'Default').join(' / ')}</p>
                                  </div>
                                  <div className="flex flex-1 items-end justify-between text-sm">
                                  <div className='flex gap-10 items-center'>
                                  <p>Qty</p>
                                  <div className='flex items-center justify-center rounded-xl bg-gray-100'>
                                      <button aria-label="Decrease quantity" disabled={loading} onClick={()=>changeValue('decrease',product.cartItemID,product.quantity,product.productID)} className='w-[50px] text-4xl bg-gray-100 rounded-l-lg disabled:opacity-50'>-</button>
                                      <p className='bg-gray-100 w-[20px]'>{product.quantity}</p>
                                      <button aria-label="Increase quantity" disabled={loading} onClick={()=>changeValue('increase',product.cartItemID,product.quantity,product.productID)} className='w-[40px] text-4xl bg-gray-100 rounded-r-lg disabled:opacity-50'>+</button>
                                  </div>
                                
                            </div>

                                    <div className="flex">
                                      <button
                                      disabled={loading}
                                      onClick={()=>removeItem(product.cartItemID,product.productID)}
                                        type="button"
                                        className="font-medium text-primary-700 hover:text-primary-500 disabled:opacity-50"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-gray-200 px-4 py-6 sm:px-6">
                      <FreeShippingProgress subtotal={total} />
                      <div className="flex justify-between text-base font-medium text-gray-900">
                        <p>Subtotal</p>
                        <p>{ctx ? formatCtx(shownSubtotal, ctx) : money(total)}</p>
                      </div>
                      <p className="mt-0.5 text-sm text-gray-500">Shipping and taxes calculated at checkout.</p>
                      {note && <p role="alert" className="mt-2 text-sm text-red-600">{note}</p>}
                      <div className="mt-6">
                        {cartlist.length === 0 ? null : isLogged ? <Link
                        href={`/cart-checkout`}
                          onClick={toggleCart}
                          className="flex items-center justify-center rounded-md border border-transparent bg-primary-600 px-6 py-3 text-base font-medium text-white shadow-xs hover:bg-primary-700"
                        >
                          Checkout
                        </Link>:
                        <div className="flex flex-col gap-3">
                          <Link
                          href={'/guest-cart-checkout'}
                            className="flex items-center justify-center rounded-md border border-transparent bg-primary-600 px-6 py-3 text-base font-medium text-white shadow-xs hover:bg-primary-700"
                          >
                            Checkout as guest
                          </Link>
                          <Link
                          href={'/sign-in?next=/cart-checkout'}
                            className="flex items-center justify-center rounded-md border border-gray-300 px-6 py-3 text-base font-medium text-gray-700 hover:bg-gray-50"
                          >
                            Log in to checkout
                          </Link>
                        </div>
                        }
                      </div>
                      <div className="mt-6 flex justify-center text-center text-sm text-gray-500">
                        <p>
                          or{' '}
                          <button
                            type="button"
                            className="font-medium text-primary-700 hover:text-primary-500"
                            onClick={toggleCart}
                          >
                            Continue Shopping
                            <span aria-hidden="true"> &rarr;</span>
                          </button>
                        </p>
                      </div>
                    </div>
                  </div>
                </DialogPanel>
              </TransitionChild>
            </div>
          </div>
        </div>
      </Dialog>
    </Transition>
  )
}
