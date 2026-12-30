import { SOCIALS, STORE_NAME } from '@/Helpers/store';
import Link from 'next/link'
import React,{useState} from 'react'
import { navBtns } from '@/app/data'
import Account from './DropdownMenu/Account';
import CurrencyPicker from './CurrencyPicker';
import ThemeToggle from './ThemeToggle';
import SearchBox from './SearchBox';
import FreeShippingBanner from './FreeShippingBanner';
import { useMenu } from '@/Helpers/MenuContext';
import Product from './DropdownMenu/Product';
import Category from './DropdownMenu/Category';
import { HeartIcon,ShoppingBagIcon } from '@heroicons/react/24/outline';
const Navbar = () => {
    const socialMedia = ['facebook','twitter','instagram','linkedin'];
    const { toggleCart, toggleFav } = useMenu();
    const [isDropdownVisible, setDropdownVisible] = useState<boolean>(false);
    const [selectIndex, setselectIndex] = useState<number | null>(null);
    return (
    <nav className='w-full h-auto flex flex-col items-center'>
        <div className='h-[50px] w-full justify-evenly items-center border-b hidden sm:flex'>
            <div className='flex w-[80%] justify-between'>
                <div className='flex gap-2'>
                    {SOCIALS.map(s=>
                        <a key={s.name} href={s.url} target='_blank' rel='noopener noreferrer' aria-label={s.label} className='text-[16px] text-silver bg-gray-200 w-[25px] rounded-md text-center hover:bg-primary-600 hover:text-white'><i aria-hidden className={`fa-brands fa-${s.name}`}></i></a>
                    )}
                    
                </div>
                <div>
                    <FreeShippingBanner />
                </div>
                <div>
                    <div className='flex items-center gap-3'><CurrencyPicker /></div>
                </div>
            </div>
        </div>
        <div className='w-full h-auto flex flex-col justify-between items-center border-b'>
            <div className='flex justify-evenly items-center w-full flex-col sm:flex-row gap-2 sm:gap-0'>
                <div className='w-[80%] flex justify-between items-center flex-col sm:flex-row sm:gap-0'>
                    <div>
                        <Link className='mr-2.5 text-[26px] font-bold whitespace-nowrap' href={"/"} aria-label={`${STORE_NAME} home`}><span className='text-[36px]' aria-hidden>{STORE_NAME.charAt(0)}</span><span aria-hidden>{STORE_NAME.slice(1)}</span></Link>
                    </div>
                    <SearchBox />
                    <div className='gap-5 text-davysilver my-8 hidden sm:flex sm:items-center'>
                        {/* <button><i className="fa-regular fa-user fa-xl"></i></button> */}
                        <ThemeToggle header />
                        <Account/>
                        <button onClick={toggleFav} aria-label="Open favourites"><HeartIcon width={40}/></button>
                        <button onClick={toggleCart} aria-label="Open cart"><ShoppingBagIcon width={40}/></button>
                    </div>
                </div>
            </div>
        </div>
        <div className='h-[50px] w-full mt-2 justify-center items-center hidden lg:flex'>
            <div className='flex'>
                {navBtns.map((btn,index)=>
                <div key={index} onMouseEnter={()=>{setDropdownVisible(true);setselectIndex(index)}} onMouseLeave={()=>{setDropdownVisible(false);setselectIndex(null)}} className="relative items-center">
                    {btn.catLink
                        ? <Link href={btn.catLink} className='button-with-border inline-block whitespace-nowrap text-[16px] m-6 text-gray-700 font-semibold tracking-wide hover:text-primary-700'>{btn.name.toUpperCase()}</Link>
                        : <button type='button' aria-haspopup='true' className='button-with-border whitespace-nowrap text-[16px] m-6 text-gray-700 font-semibold tracking-wide hover:text-primary-700'>{btn.name.toUpperCase()}</button>}
                    {selectIndex === index && isDropdownVisible && btn.name==='Categories' && (<Category/>)}
                    {selectIndex === index && btn.isExtendable && isDropdownVisible && (
                    <Product options={btn.extendables} />
                    )}
                </div>
                )}
            </div>
        </div>
    </nav>
  )
};

export default Navbar