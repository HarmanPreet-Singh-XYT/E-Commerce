"use client"
import { featuresSec } from '@/app/data'
import Link from 'next/link'
import React from 'react'

const Details = () => {
  return (
    <div className='flex w-full flex-wrap justify-center mt-5 gap-8 px-4'>
        <div className='w-full max-w-md'>
            <p className='tracking-base text-xl font-semibold text-eblack border-b pb-3 border-b-gray-200 tracking-wide'>Our Services</p>
            <div className='rounded-xl w-full border p-8 mt-8 flex flex-col gap-4'>
                {featuresSec.map((each,index)=>
                    <Link key={index} href='/our-services' className='flex justify-start items-center gap-5 group'>
                    <div className='w-[40px] h-[40px] flex items-center'><i className={`${each.icon} text-primary-700 group-hover:text-black`} aria-hidden></i></div>
                    <div>
                        <p className='font-semibold tracking-wide text-silver'>{each.title}</p>
                        <p className=' text-sm tracking-wide text-silver'>{each.description}</p>
                    </div>
                    </Link>
                )}
            </div>
        </div>
    </div>
  )
}

export default Details
