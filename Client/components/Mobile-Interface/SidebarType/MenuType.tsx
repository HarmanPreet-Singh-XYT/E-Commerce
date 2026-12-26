import { SOCIALS } from '@/Helpers/store';
import React,{useState, useEffect} from 'react'
import Link from 'next/link';
import { navBtns } from '@/app/data'
import { useMenu } from '@/Helpers/MenuContext';
import signOutHandler from '@/app/api/signout';
import { adminMe } from '@/app/api/admin';
import { sellerMe } from '@/app/api/seller';
import { msgList } from '@/app/api/messages';
import { useApp } from '@/Helpers/AccountDialog';
const MenuType = () => {
    const {appState} = useApp();
    const loggedIn = appState.loggedIn;
    const { toggleSidebar } = useMenu();
    const [collapsedIndex, setCollapsedIndex] = useState<number | null>(null);
    const [isAdmin, setIsAdmin] = useState(false);
    const [sellerStatus, setSellerStatus] = useState<string | null>(null);
    const [unread, setUnread] = useState(0);
    useEffect(() => {
        if (!loggedIn) { setIsAdmin(false); setSellerStatus(null); setUnread(0); return; }
        let live = true;
        adminMe().then(r => { if (live) setIsAdmin(r.status === 200); });
        sellerMe().then(r => { if (live) setSellerStatus(r.status === 200 ? r.data?.seller?.status ?? null : null); });
        msgList('customer').then(r => { if (live) setUnread(r.status === 200 ? r.data?.unread ?? 0 : 0); });
        return () => { live = false; };
    }, [loggedIn]);
    const handleToggle = (index: number) => {
        setCollapsedIndex((prevIndex) => (prevIndex === index ? null : index));
    };
    async function signOut(){
        await signOutHandler();
        window.location.assign('/');
      }
  return (
    <>
            <div className='flex w-[90%] items-center justify-between border-b pb-4 -left-96'>
                <p className='text-primary-700 font-bold text-xl tracking-wide'>Menu</p>
                <button aria-label='Close menu' onClick={toggleSidebar}><i aria-hidden className="fa-solid fa-xmark fa-xl"></i></button>
            </div>
            <div className='w-[90%]'>
                {navBtns.map((each,index)=> each.name != 'Categories' &&
                <div key={index}>
                    {each.isExtendable ? (
                    <div onClick={()=>handleToggle(index)} className='flex mt-3 border-b pb-3 tracking-wider justify-between hover:cursor-pointer'>
                        <p className='text-gray-700'>{each.name}</p>
                        <p className='text-silver font-bold'>{collapsedIndex === index ? '-' : '+'}</p>
                    </div>
                    ) : each.catLink ? (
                    <Link href={each.catLink} onClick={toggleSidebar} className='flex mt-3 border-b pb-3 tracking-wider justify-between hover:cursor-pointer'>
                        <p className='text-gray-700'>{each.name}</p>
                    </Link>
                    ) : (
                    <div className='flex mt-3 border-b pb-3 tracking-wider justify-between'>
                        <p className='text-gray-700'>{each.name}</p>
                    </div>
                    )}
                    {each.isExtendable && <div
                        className={`transition-[max-height] duration-400 ease-linear overflow-hidden ${
                            collapsedIndex === index ? 'max-h-[160px]' : 'max-h-0'
                        }`}>
                        {(
                            <div className='border-b pb-2'>
                                {each.catLink && <Link href={each.catLink} onClick={toggleSidebar} className='flex justify-between mt-1 items-center font-medium text-primary-700 hover:text-black'>
                                    <p className='tracking-[1px]'>View all {each.name}</p>
                                </Link>}
                                {each.extendables.map((link, linkIndex) =>
                                    <Link href={link.link} onClick={toggleSidebar} key={linkIndex} className='flex justify-between mt-1 items-center text-silver hover:text-black'>
                                        <p className='tracking-[1px]'>{link.title}</p>
                                    </Link>
                                )}
                            </div>
                        )}
                    </div>}
                </div>
                )}
            </div>
            <div className='flex gap-2 mt-4 mb-4'>
                {SOCIALS.map(s=>
                    <a key={s.name} href={s.url} target='_blank' rel='noopener noreferrer' aria-label={s.label} className='flex items-center justify-center text-[16px] text-silver bg-gray-200 w-[40px] h-[40px] rounded-lg hover:bg-primary-600 hover:text-white'>
                        <i aria-hidden className={`fa-brands fa-${s.name} fa-xl`}></i>
                    </a>
                )}
            </div>
            <div className='w-[90%] border-t'>
                <div className='pb-2 flex flex-col gap-2 pt-5'>
                    {loggedIn ? <>
                        <Link href='/account-settings' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Settings</p></Link>
                        <Link href='/orders' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Orders</p></Link>
                        <Link href='/messages' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Messages{unread > 0 ? ` (${unread})` : ''}</p></Link>
                        {isAdmin && <Link href='/admin' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Admin panel</p></Link>}
                        {sellerStatus && ['approved', 'suspended', 'closed'].includes(sellerStatus)
                          ? <Link href='/seller' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Seller dashboard</p></Link>
                          : <Link href='/sell' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>{sellerStatus === 'pending' ? 'Seller application' : 'Sell on our store'}</p></Link>}
                        <button onClick={signOut} className='flex justify-between mt-1 items-center text-gray-700 pb-4 hover:text-black'>Sign Out</button>
                    </> : <>
                        <Link href='/sign-up' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Register</p></Link>
                        <Link href='/sign-in' onClick={toggleSidebar} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'><p className='tracking-[1px]'>Sign In</p></Link>
                    </>}
                </div>
            </div>
    </>
  )
}

export default MenuType
