import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { UserIcon } from '@heroicons/react/24/outline';
import { useApp } from '@/Helpers/AccountDialog';
import { useAppSelector } from '@/app/hooks';
import signOutHandler from '@/app/api/signout';
import { useRouter } from 'next/navigation';
import { adminMe } from '@/app/api/admin';
import { sellerMe } from '@/app/api/seller';
import { msgList } from '@/app/api/messages';
const Account = () => {
  const [isDropdownVisible, setDropdownVisible] = useState(false);
  const { appState } = useApp();
  const router = useRouter();
  const userName = useAppSelector((state)=>state.userState.defaultAccount.userName);
  const [isAdmin, setIsAdmin] = useState(false);
  const [sellerStatus, setSellerStatus] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!appState.loggedIn) { setIsAdmin(false); setSellerStatus(null); setUnread(0); return; }
    let live = true;
    adminMe().then(r => { if (live) setIsAdmin(r.status === 200); });
    msgList('customer').then(r => { if (live) setUnread(r.status === 200 ? r.data?.unread ?? 0 : 0); });
    sellerMe().then(r => { if (live) setSellerStatus(r.status === 200 ? r.data?.seller?.status ?? null : null); });
    return () => { live = false; };
  }, [appState.loggedIn]);
  async function signOut(){
    await signOutHandler();
    // A full navigation drops the in-memory Redux account/cart/wishlist state with the cookie.
    window.location.assign('/signed-out');
  }
  // Hovering already opens the menu, so a click must not toggle it shut again; leaving, Escape and blur close it.
  return (
    <div onMouseEnter={()=>setDropdownVisible(true)} onMouseLeave={()=>setDropdownVisible(false)}
      onFocus={()=>setDropdownVisible(true)} onBlur={(e)=>{ if(!e.currentTarget.contains(e.relatedTarget as Node)) setDropdownVisible(false); }}
      onKeyDown={(e)=>{ if(e.key==='Escape') setDropdownVisible(false); }}
      className="relative mx-auto my-auto">
      <button className='mb-2' aria-label='Account menu' aria-haspopup='menu' aria-expanded={isDropdownVisible} onClick={()=>setDropdownVisible(true)}>
        <span className="relative inline-block"><UserIcon width={40} aria-hidden/>{unread > 0 && <span className="absolute right-0 top-0 h-3 w-3 rounded-full bg-primary-600 ring-2 ring-white" aria-hidden />}</span>
      </button>
      {(isDropdownVisible && appState.loggedIn) && (
        <div id="dropdownAvatar" className="z-30 bg-white divide-y divide-gray-100 rounded-lg absolute shadow-sm w-44">
          <div className="px-4 py-3 text-sm text-gray-500 ">
            <div>{userName}</div>
          </div>
          <ul className="py-2 text-sm text-gray-700" aria-labelledby="dropdownUserAvatarButton">
            <li>
              <Link href="/account-settings" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Settings</Link>
            </li>
            <li>
              <Link href="/orders" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Orders</Link>
            </li>
            <li>
              <Link href="/messages" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Messages{unread > 0 ? ` (${unread})` : ''}</Link>
            </li>
            {isAdmin && (
              <li>
                <Link href="/admin" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Admin panel</Link>
              </li>
            )}
            {sellerStatus && ['approved', 'suspended', 'closed'].includes(sellerStatus) && (
              <li>
                <Link href="/seller" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Seller dashboard</Link>
              </li>
            )}
            {(!sellerStatus || !['approved', 'suspended', 'closed'].includes(sellerStatus)) && (
              <li>
                <Link href="/sell" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">{sellerStatus === 'pending' ? 'Seller application' : 'Sell on our store'}</Link>
              </li>
            )}
          </ul>
          <div className="py-2">
            <button onClick={signOut} className="block px-4 w-full text-start py-2 text-sm text-gray-400 hover:bg-gray-100">Sign out</button>
          </div>
        </div>
      )}
      {(isDropdownVisible && !appState.loggedIn) && (
        <div id="dropdownAvatar" className="z-30 bg-white divide-y divide-gray-100 rounded-lg absolute shadow-sm w-44">
          <div className="px-4 py-3 text-sm text-gray-500 flex gap-2">
            <div>New User?</div>
            <Link href='/sign-up' className='text-primary-800'>Register</Link>
          </div>
          <ul className="py-2 text-sm text-gray-700" aria-labelledby="dropdownUserAvatarButton">
            <li>
              <Link href="/sign-in" className="block px-4 py-2 text-primary-800 hover:bg-gray-100">Sign In</Link>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
};

export default Account;
