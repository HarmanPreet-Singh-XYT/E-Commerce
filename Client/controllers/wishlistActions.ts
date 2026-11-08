import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { moveWishlistToCartHandler } from '@/app/api/itemLists';
import { useAppDispatch } from '@/app/hooks';
import { removeItemFromWishlist } from '@/features/UIUpdates/CartWishlist';
import { useApp } from '@/Helpers/AccountDialog';
import userData from './userData';

/**
 * "Add to cart" for a saved item. Items with a single option go straight into the cart; if there
 * is a real choice (colour/size) the customer is taken to the product to make it. Logged-out
 * visitors only have a local wishlist, so they are sent to the product page too.
 */
export default function useWishlistToCart() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { appState } = useApp();
  const { grabUserData } = userData();
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busyID, setBusyID] = useState<number | null>(null);

  const move = async (item: { wishlistItemID: number; productID: number }, onNavigate?: () => void) => {
    setMessage(null);
    if (!appState.loggedIn) { onNavigate?.(); router.push(`/product/${item.productID}`); return; }
    setBusyID(item.wishlistItemID);
    const r = await moveWishlistToCartHandler(item.wishlistItemID);
    setBusyID(null);
    if (r.status === 200) {
      dispatch(removeItemFromWishlist(item.productID));
      await grabUserData(); // refresh the cart with the server's rows
      setMessage({ kind: 'ok', text: 'Moved to your cart.' });
    } else if (r.data?.code === 'NEEDS_OPTIONS') {
      onNavigate?.();
      router.push(`/product/${r.data.productid ?? item.productID}`);
    } else {
      setMessage({ kind: 'error', text: r.data?.error ?? 'Could not add this item to your cart.' });
    }
  };
  return { move, message, busyID };
}
