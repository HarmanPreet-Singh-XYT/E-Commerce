import { SOCIALS } from '@/Helpers/store';
import Link from 'next/link'
import React,{useState} from 'react'
import { navBtns } from '@/app/data'
import Account from './DropdownMenu/Account';
import CurrencyPicker from './CurrencyPicker';
import FreeShippingBanner from './FreeShippingBanner';
import { useMenu } from '@/Helpers/MenuContext';
import Product from './DropdownMenu/Product';
import Category from './DropdownMenu/Category';
import { useRouter } from 'next/navigation'
import { HeartIcon,ShoppingBagIcon } from '@heroicons/react/24/outline';
const Navbar = () => {
    const router = useRouter()
    const socialMedia = ['facebook','twitter','instagram','linkedin'];
    const { toggleCart, toggleFav } = useMenu();
    const [isDropdownVisible, setDropdownVisible] = useState<boolean>(false);
    const [selectIndex, setselectIndex] = useState<number | null>(null);
    function searchRedirect(e:any){
        e.preventDefault();
        router.push(`/search/${(e.target.searchEntry.value.split(' ').join('-'))}`)
    }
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
                    <div className='flex items-center gap-3'><CurrencyPicker /><p className='text-[18px] hidden sm:block text-sm font-medium'>Shop Now</p></div>
                </div>
            </div>
        </div>
        <div className='w-full h-auto flex flex-col justify-between items-center border-b'>
            <div className='flex justify-evenly items-center w-full flex-col sm:flex-row gap-2 sm:gap-0'>
                <div className='w-[80%] flex justify-between items-center flex-col sm:flex-row sm:gap-0'>
                    <div>
                        <Link className='mr-2.5 text-[26px] font-bold' href={"/"}><span className='text-[36px]'>H</span>-Comm</Link>
                    </div>
                    <form onSubmit={searchRedirect} className='border-[1.5px] rounded-[10px] h-[42px] w-[90%] sm:w-[600px] mb-5 sm:mb-0 flex justify-between items-center'>
                        <input name='searchEntry' aria-label='Search products' placeholder='Enter your product name...' type='text' className='outline-0 ml-5 text-[20px] w-[90%] placeholder:text-base placeholder:text-silver'/>
                        <button type='submit' aria-label='Search' className='text-[16px] mr-2'><i aria-hidden className="fa-solid fa-magnifying-glass"></i></button>
                    </form>
                    <div className='gap-5 text-davysilver my-8 hidden sm:flex sm:items-center'>
                        {/* <button><i className="fa-regular fa-user fa-xl"></i></button> */}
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
                    <button onClick={() => router.push(btn.catLink)} key={index} className='button-with-border text-[16px] m-6 text-gray-700 font-semibold tracking-wide hover:text-primary-700'>{btn.name.toUpperCase()}</button>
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