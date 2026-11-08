import { money } from '@/components/Admin/format';
import { useState } from 'react';
import React from 'react'
import formatDate from '@/app/api/dateConvert';
interface UserCoupon {
  couponid: number;
  code: string;
  description: string;
  discountpercentage: number;
  maxdiscountamount: number;
  minpurchaseamount: number;
  validuntil: string;
}
const Coupons = ({Component}:{Component:UserCoupon[]}) => {
  const [copied, setCopied] = useState<string|null>(null);
  return (
    <div className='w-full h-full py-4 px-4 overflow-auto'>
      <h1 className='text-xl font-semibold'>Available Coupons</h1>
      {Component.length===0 && <p className='mt-3 text-sm text-silver'>You have no coupons right now. Offers sent to you will show up here.</p>}
      <div className='flex flex-col'>
        {Component.map((each,index)=>
        <div key={index} className='flex flex-col gap-4 py-2 px-2'>
          <div className='text-sm font-medium flex flex-col gap-1 shadow-sm bg-white px-4 py-4 rounded-xl'>
            <div className='flex justify-between'>
                <p className='text-green-400'>Up to {Math.round(each.discountpercentage)}% off (max {money(each.maxdiscountamount)})</p>
                <p className='text-silver'>Valid till {formatDate(each.validuntil)}</p>
            </div>
            <div>
                <div className='flex justify-between gap-2'>
                    <p>{each.description}</p>
                    <p>{'('}Minimum purchase: {money(each.minpurchaseamount)}{')'}</p>
                </div>
                <div className='flex items-center gap-3'>
                  <p className='text-primary-800 font-mono'>{each.code}</p>
                  <button type='button' onClick={async()=>{ try { await navigator.clipboard.writeText(each.code); setCopied(each.code); setTimeout(()=>setCopied(c=>c===each.code?null:c),2000); } catch { setCopied(null); } }}
                    className='rounded-md border border-gray-300 px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-50'>
                    {copied===each.code ? 'Copied!' : 'Copy'}<span className='sr-only'> code {each.code}</span>
                  </button>
                </div>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  )
}

export default Coupons