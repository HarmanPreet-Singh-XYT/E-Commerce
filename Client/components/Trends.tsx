"use client"
import React, { useEffect, useState } from 'react';
import { topCat } from '@/app/data';
import Link from 'next/link';
import categoryCountsHandler from '@/app/api/categoryCounts';

// "/sub-category/fashion/dress-&-frock" -> "FASHION|Dress & Frock", the same shape the server groups by.
const tileKey = (link:string) => {
  const [main, sub] = link.split('/').slice(2).map(part => { try { return decodeURIComponent(part); } catch { return part; } });
  return `${main.toUpperCase()}|${sub.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}`;
};

const Trends = () => {
  // Categories the catalog reports as empty are hidden rather than shown with "(0)".
  // Counts come from the catalog; until they load (or if they fail) a tile shows no number rather than a made-up one.
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    categoryCountsHandler().then(res => {
      if (res.status !== 200) return;
      const next: Record<string, number> = {};
      for (const r of res.data.data) next[`${r.maincategory}|${r.name}`] = r.count;
      setCounts(next);
    });
  }, []);
  return (
    <div className='w-[80%] min-w-[300px] h-auto gap-5 m-5 flex justify-center'>
        <div className='flex overflow-x-auto gap-5 snap-proximity snap-x'>
            {topCat.filter(Cat => counts[tileKey(Cat.showLink)] !== 0).map((Cat,index)=>
                <div key={index} className='min-w-[300px] mb-2 min-h-[80px] rounded-[10px] border flex justify-between items-center snap-center'>
                    <div className='flex flex-row ml-2 items-center justify-center'>
                        <div className='p-[4px] rounded-[10px] bg-gray-100'>
                            <img className='w-[25px] h-[25px] m-[10px]' src={Cat.imgLink} alt='' aria-hidden/>
                        </div>
                            <div className='ml-4'>
                                <p className='text-[14px] font-bold text-gray-800 tracking-[1px]'>{Cat.name}</p>
                                <Link href={Cat.showLink} className='text-[14px] font-semibold tracking-[0.5px] text-primary-700'>Show All</Link>
                            </div>
                        </div>
                    <div className='h-[60%] mr-5'>
                        {counts[tileKey(Cat.showLink)] !== undefined && <p className=' text-[12px] text-silver'>({counts[tileKey(Cat.showLink)]})</p>}
                    </div>
                </div>
            )}
        </div>
    </div>
  )
}

export default Trends