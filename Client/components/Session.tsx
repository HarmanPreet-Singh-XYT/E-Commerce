import React,{useEffect,useLayoutEffect,useRef} from 'react'
import userData from '@/controllers/userData';
import useAuth from '@/controllers/Authentication';
import { useApp } from '@/Helpers/AccountDialog';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { setCart } from '@/features/UIUpdates/CartWishlist';
import { mergeCartHandler } from '@/app/api/itemLists';
import { clearGuestCart, loadGuestCart, saveGuestCart, toApiItems } from '@/Helpers/guestCart';

const Session = () => {
    const {checkSession} = useAuth();
    const { grabUserData } = userData();
    const { appState } = useApp();
    const dispatch = useAppDispatch();
    const cart = useAppSelector((state) => state.cartWishlist.cart);
    // Don't write the (still empty) in-memory cart over the saved one before it has been loaded.
    const ready = useRef(false);

    async function sync(){
      const session = await checkSession();
      const local = loadGuestCart();
      if(session?.success){
        // Signed in: fold the cart built while logged out into the account cart, then drop the local copy.
        if(local.length > 0){
          const merged = await mergeCartHandler(toApiItems(local));
          if(merged.status === 200) clearGuestCart();
        }
      }else if(local.length > 0){
        dispatch(setCart(local));
      }
      ready.current = true;
      await grabUserData();
    }
    useLayoutEffect(() => {
      sync();
    }, []);

    // While logged out, keep the saved cart in step with the one on screen.
    useEffect(() => {
      if(ready.current && !appState.loggedIn) saveGuestCart(cart as any);
    }, [cart, appState.loggedIn]);
    return <></>
}

export default Session;
