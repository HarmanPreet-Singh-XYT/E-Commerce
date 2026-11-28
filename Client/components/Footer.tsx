import React from 'react'
import { footerCategories, footerSections } from '@/app/data'
import Link from 'next/link'
import NewsletterForm from './NewsletterForm'
import { STORE_NAME } from '@/Helpers/store'
const Footer = () => {
  return (
    <footer className='bg-footerblack  w-full flex flex-col'>
        <div className='flex flex-col justify-center items-center border-b border-b-silver mt-16 pb-16'>
            <div className='ml-4 mr-4'>
            <p className='text-primary-400 font-semibold text-base tracking-wide'>BRAND DIRECTORY</p>
                {footerCategories.map((each,index)=>
                    <div key={index} className='flex mt-5 flex-wrap items-center'>
                        <p className='text-footergray font-semibold'>{each.name} :</p>
                                {each.subcategories.map((each1,index)=>
                                    <div key={index} className='flex'>
                                        <Link href={each1.subcatLink} className='text-silver tracking-wide ml-2 hover:text-gray-300'>{each1.name}</Link>
                                        <span className='bg-silver w-px ml-2 h-[20px]'></span>
                                    </div>
                                )}
                    </div>
                )}
            </div>
        </div>
        <div className='relative flex flex-row pb-14 gap-10 flex-wrap border-b justify-evenly border-b-silver'>
            {footerSections.map((each,index)=>
                <div key={index} className='flex flex-col'>
                    <p className='text-white mt-16 font-bold text-md tracking-wide mb-1'>{each.sectionName}</p>
                    <span className='border-b w-16 border-b-primary-400 mb-6'></span>
                    <div className='gap-2 flex flex-col'>
                        {each.items.map((each1,index)=>
                            <Link href={each1.link} key={index} className='text-silver hover:text-gray-400'>{each1.title}</Link>
                        )}
                    </div>
                </div>
            )}
        </div>
        <div className='flex justify-center py-10 border-b border-b-silver'><NewsletterForm/></div>
        <div className='w-full h-50 gap-2 flex flex-col items-center mt-4 mb-16 lg:mb-0'>
            <div className='flex flex-wrap justify-center gap-6 pb-2 text-sm'>
                <Link href='/track' className='text-silver hover:text-gray-300'>Track an order</Link>
                <Link href='/contact' className='text-silver hover:text-gray-300'>Contact us</Link>
                <Link href='/faq' className='text-silver hover:text-gray-300'>Help &amp; FAQ</Link>
                <Link href='/affiliate' className='text-silver hover:text-gray-300'>Affiliates</Link>
                <Link href='/referral' className='text-silver hover:text-gray-300'>Refer &amp; earn</Link>
                <Link href='/loyalty' className='text-silver hover:text-gray-300'>Rewards</Link>
                <Link href='/become-a-rider' className='text-silver hover:text-gray-300'>Deliver with us</Link>
            </div>
            <img height={50} src='/assets/payment.png' alt='Accepted payment methods'/>
            <p className='text-silver font-semibold tracking-[2px] lg:pb-0'>Copyright &copy; {new Date().getFullYear()} {STORE_NAME}. All rights reserved.</p>
        </div>
    </footer>
  )
}

export default Footer