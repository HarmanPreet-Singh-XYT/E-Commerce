import React, { useEffect, useState } from 'react';
import { UserIcon } from '@heroicons/react/24/outline';
import { useApp } from '@/Helpers/AccountDialog';
import { useAppSelector } from '@/app/hooks';
import signOutHandler from '@/app/api/signout';
import { useRouter } from 'next/navigation';
import { adminMe } from '@/app/api/admin';
import { sellerMe } from '@/app/api/seller';
const Account = () => {
  const [isDropdownVisible, setDropdownVisible] = useState(false);
  const { appState } = useApp();
  const router = useRouter();
  const userName = useAppSelector((state)=>state.userState.defaultAccount.userName);
  const [isAdmin, setIsAdmin] = useState(false);
  const [sellerStatus, setSellerStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!appState.loggedIn) { setIsAdmin(false); setSellerStatus(null); return; }
    let live = true;
    adminMe().then(r => { if (live) setIsAdmin(r.status === 200); });
    sellerMe().then(r => { if (live) setSellerStatus(r.status === 200 ? r.data?.seller?.status ?? null : null); });
    return () => { live = false; };
  }, [appState.loggedIn]);
  function signOut(){
    signOutHandler();
    router.push('/signed-out');
  }
  return (
    <div onMouseEnter={()=>setDropdownVisible(true)} onMouseLeave={()=>setDropdownVisible(false)}
      onFocus={()=>setDropdownVisible(true)} onBlur={(e)=>{ if(!e.currentTarget.contains(e.relatedTarget as Node)) setDropdownVisible(false); }}
      onKeyDown={(e)=>{ if(e.key==='Escape') setDropdownVisible(false); }}
      className="relative mx-auto my-auto">
      <button className='mb-2' aria-label='Account menu' aria-haspopup='menu' aria-expanded={isDropdownVisible} onClick={()=>setDropdownVisible(v=>!v)}>
        <UserIcon width={40} aria-hidden/>
      </button>
      {(isDropdownVisible && appState.loggedIn) && (
        <div id="dropdownAvatar" className="z-30 bg-white divide-y divide-gray-100 rounded-lg absolute shadow-sm w-44">
          <div className="px-4 py-3 text-sm text-gray-500 ">
            <div>{userName}</div>
          </div>
          <ul className="py-2 text-sm text-gray-700" aria-labelledby="dropdownUserAvatarButton">
            <li>
              <a href="/account-settings" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Settings</a>
            </li>
            <li>
              <a href="/orders" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Orders</a>
            </li>
            <li>
              <a href="/messages" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Messages</a>
            </li>
            {isAdmin && (
              <li>
                <a href="/admin" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Admin panel</a>
              </li>
            )}
            {sellerStatus && ['approved', 'suspended', 'closed'].includes(sellerStatus) && (
              <li>
                <a href="/seller" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">Seller dashboard</a>
              </li>
            )}
            {(!sellerStatus || !['approved', 'suspended', 'closed'].includes(sellerStatus)) && (
              <li>
                <a href="/sell" className="block px-4 py-2 hover:bg-gray-100 text-gray-500">{sellerStatus === 'pending' ? 'Seller application' : 'Sell on our store'}</a>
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
            <a href='/sign-up' className='text-primary-800'>Register</a>
          </div>
          <ul className="py-2 text-sm text-gray-700" aria-labelledby="dropdownUserAvatarButton">
            <li>
              <a href="/sign-in" className="block px-4 py-2 text-primary-800 hover:bg-gray-100">Sign In</a>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
};

export default Account;
