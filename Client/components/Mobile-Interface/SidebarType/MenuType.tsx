import { SOCIALS } from '@/Helpers/store';
import React,{useState} from 'react'
import { navBtns } from '@/app/data'
import { useMenu } from '@/Helpers/MenuContext';
import signOutHandler from '@/app/api/signout';
import { useRouter } from 'next/navigation';
import { useApp } from '@/Helpers/AccountDialog';
const MenuType = () => {
    const socialMedia = ['facebook','twitter','instagram','linkedin'];
    const {appState} = useApp();
    const loggedIn = appState.loggedIn;
    const { toggleSidebar } = useMenu();
    const [collapsedIndex, setCollapsedIndex] = useState<number | null>(null);
    const handleToggle = (index: number) => {
        setCollapsedIndex((prevIndex) => (prevIndex === index ? null : index));
    };
    const router = useRouter();
    const handleColl = (index:number) => {
        setCollapsedIndex(collapsedIndex === index ? null : index);
    };
    const AccBtns = [
        {
            name: 'loggedIn',
            isExtendable: true,
            extendables: [
                { title: 'Settings', link: '/account-settings' },
                { title: 'Orders', link: '/orders' },
            ]
        },
        {
            name: 'login',
            isExtendable: true,
            extendables: [
                { title: 'Register', link: '/sign-up' },
                { title: 'Sign In', link: '/sign-in' },
            ]
        }
        // Add other nav buttons here if needed
    ];
    function signOut(){
        signOutHandler();
        router.refresh();
        router.push('/');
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
                    <div onClick={()=>{each.name!='Blog' ? handleToggle(index) : router.push('/blog')}} className='flex mt-3 border-b pb-3 tracking-wider justify-between hover:cursor-pointer'>
                        <p className='text-gray-700'>{each.name}</p>
                        {each.isExtendable && <p className='text-silver font-bold'>{collapsedIndex === index ? '-' : '+'}</p>}
                    </div>
                    {each.isExtendable && <div
                        className={`transition-[max-height] duration-400 ease-linear overflow-hidden ${
                            collapsedIndex === index ? 'max-h-[160px]' : 'max-h-0'
                        }`}>
                        {(
                            <div className='border-b pb-2'>
                                {each.extendables.map((link, linkIndex) =>
                                    <a href={link.link} key={linkIndex} className='flex justify-between mt-1 items-center text-silver hover:text-black'>
                                        <p className='tracking-[1px]'>{link.title}</p>
                                    </a>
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
                {AccBtns.map((each,index)=> 
                <div key={index}>
                    <div key={index}
                        className={`transition-[max-height] duration-400 ease-linear overflow-hidden ${
                            'max-h-[160px]'
                        }`}>
                            <div className='pb-2 flex flex-col gap-2 pt-5 '>
                                {each.extendables.map((link, linkIndex) => loggedIn ? each.name === 'loggedIn' &&
                                    <a href={link.link} key={linkIndex} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'>
                                        <p className='tracking-[1px]'>{link.title}</p>
                                    </a>
                                    : each.name === 'login' &&
                                    <a href={link.link} key={linkIndex} className='flex justify-between mt-1 items-center text-gray-700 border-b pb-4 hover:text-black'>
                                        <p className='tracking-[1px]'>{link.title}</p>
                                    </a>
                                )}
                                
                            </div>
                    </div>
                </div>
                )}
                {loggedIn && <button onClick={signOut} className='flex justify-between mt-1 items-center text-gray-700  pb-4 hover:text-black'>Sign Out</button>}
            </div>
    </>
  )
}

export default MenuType