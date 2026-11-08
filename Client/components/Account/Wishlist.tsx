import { money } from '@/components/Admin/format';
import { wishlistDeleteHandler } from '@/app/api/itemLists';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { removeItemFromWishlist } from '@/features/UIUpdates/CartWishlist';
import { useApp } from '@/Helpers/AccountDialog';
import React from 'react'
import useWishlistToCart from '@/controllers/wishlistActions'
interface Wishlist{
  wishlistItemID:number;
  productID:number;
  productImg:string;
  productAlt:string;
  productName:string;
  productPrice:number;
}
const Wishlist = ({Component,loading,setLoading}:{Component:Wishlist[],loading:boolean,setLoading:React.Dispatch<React.SetStateAction<boolean>>}) => {
  const defaultAccount = useAppSelector((state) => state.userState.defaultAccount)
  const dispatch = useAppDispatch();
  const { appState } = useApp();
  const isLogged = appState.loggedIn;
  const { move, message, busyID } = useWishlistToCart();
  const [removeError, setRemoveError] = React.useState<string|null>(null);
  async function removeItem(wishlistItemID:number,productID:number){
    setLoading(true);
    setRemoveError(null);
    if(isLogged){
      const r = await wishlistDeleteHandler({wishlistItemID, userID:defaultAccount.userID});
      if(r.status !== 200){ setRemoveError('We could not remove that item. Please try again.'); setLoading(false); return; }
    }
    dispatch(removeItemFromWishlist(productID));
    setLoading(false);
    
  }
  return (
    <div className='w-full h-full py-4 px-4 overflow-auto'>
      <h1 className='text-xl font-semibold'>My Wishlist</h1>
      {message && <p role={message.kind==='error'?'alert':'status'} className={`mt-2 text-sm ${message.kind==='error'?'text-red-600':'text-green-600'}`}>{message.text}</p>}
      {removeError && <p role='alert' className='mt-2 text-sm text-red-600'>{removeError}</p>}
      {Component.length === 0 && <p className='mt-3 text-sm text-silver'>Your wishlist is empty. Save products you like and they will show up here.</p>}
      <div>
        <div className='flex justify-end mb-5'>
          {/* <button className='bg-primary-600 text-white px-4 py-2 rounded-xl'>Add all to Cart</button> */}
        </div>
        <div className='flex flex-col gap-4 py-2 px-2'>
         <div className="mt-8">
                <div className="flow-root">
                    <ul role="list" className="-my-6 divide-y divide-gray-200">
                    {Component.map((product) => (
                        <li key={product.productID} className="flex py-6">
                        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md border border-gray-200">
                            <img
                            src={product.productImg}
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
                                <p className="ml-4">{money(product.productPrice)}</p>
                            </div>
                            </div>
                            <div className="flex flex-1 items-end justify-between text-sm">
                            <button type="button" disabled={busyID===product.wishlistItemID} onClick={()=>move(product)} className="font-medium text-primary-700 hover:text-primary-500 disabled:opacity-50">Add to cart</button>

                            <div className="flex">
                                <button
                                onClick={()=>removeItem(product.wishlistItemID,product.productID)}
                                type="button"
                                className="font-medium text-primary-700 hover:text-primary-500"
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
      </div>
    </div>
  )
}

export default Wishlist