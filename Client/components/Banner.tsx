import { imgProps } from '@/Helpers/images';
import Link from 'next/link';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { bannerDataHandler } from '@/app/api/homeData';
import Loading from './Loading';
interface Banner {
  bannerid: number;
  toptitle: string;
  middletitle: string;
  bottomtitle: string;
  imglink: string;
  startprice: number;
  buttontitle: string;
  redirect_link: string;
  createdat: Date;
  updatedat: Date;
}
const Banner = () => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const data = useRef<Banner[]>([]);
  const [loading, setloading] = useState(true);

  const nextSlide = () => {
    setCurrentIndex((prevIndex) => (prevIndex + 1) % data.current.length);
  };

  const prevSlide = () => {
    setCurrentIndex((prevIndex) => (prevIndex - 1 + data.current.length) % data.current.length);
  };
  async function sync(){
    const res = await bannerDataHandler();
    switch (res.status) {
      case 200:
        data.current = res.banners.data;
        setloading(false);
        break;
      default:
        setloading(false); // the home page works without a banner
        break;
    }
  }
  useLayoutEffect(() => {
    sync();
  }, [])
  // Every banner hidden (or none loaded): show nothing rather than an empty slider.
  if (!loading && data.current.length === 0) return null;
  return (
    <div className='relative flex flex-col items-center mt-4'>
      <div className='relative max-w-[1300px] overflow-hidden'>
        <div
          className='flex transition-transform duration-500 relative'
          style={{ transform: `translateX(-${currentIndex * 100}%)` }}
        >
          {loading && <div className='w-full h-[300px]'>{loading && <div className='absolute left-0 right-0 z-50'><Loading/></div>}</div> }
          {data.current.map((each, index) => (
            <div key={index} className='shrink-0 w-full'>
              <div className='relative'>
                <img
                  className='max-h-[450px] z-10 rounded-xl object-cover w-full'
                  {...imgProps(each.imglink, '(min-width:1300px) 1300px, 100vw', { eager: index === 0 })}
                  alt=""
                />
                <div className='absolute z-15 md:hidden left-14 bottom-0 top-0 mt-auto mb-auto bg-[#fff] w-[320px] h-[220px] sm:w-[520px] sm:h-[220px] opacity-50 rounded-xl'></div>
                <div className='absolute z-20 w-[300px] h-[200px] md:h-auto sm:w-[500px] flex flex-col gap-0 md:gap-4 md:left-32 left-16 bottom-0 top-0 mt-auto mb-auto justify-center'>
                  <p className='text-primary-700 lg:text-3xl text-2xl font-medium'>{each.toptitle}</p>
                  <p className='sm:text-5xl text-2xl font-bold text-[#111827]'>{each.middletitle}</p>
                  <p className='sm:text-2xl text-xl font-medium text-silver'>
                    {each.bottomtitle}{' '}
                    <span className='lg:text-4xl font-bold'>{each.startprice}</span>
                  </p>
                  {each.redirect_link && (
                    <Link href={each.redirect_link} className='inline-block text-center sm:p-2 p-1 bg-primary-600 text-white px-5 sm:w-[130px] w-[120px] text-sm sm:text-base rounded-md font-semibold'>
                      {each.buttontitle}
                    </Link>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {data.current.length > 1 && <>
        <button
          type='button'
          aria-label='Previous slide'
          className='absolute left-4 top-1/2 transform -translate-y-1/2 bg-black/50 text-white px-2 py-1 rounded-sm focus:outline-hidden'
          onClick={prevSlide}
        >
          &#10094;
        </button>
        <button
          type='button'
          aria-label='Next slide'
          className='absolute right-4 top-1/2 transform -translate-y-1/2 bg-black/50 text-white px-2 py-1 rounded-sm focus:outline-hidden'
          onClick={nextSlide}
        >
          &#10095;
        </button>
      </>}
    </div>
  );
};

export default Banner;
