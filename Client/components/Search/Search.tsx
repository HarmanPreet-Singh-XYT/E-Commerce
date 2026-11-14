import React, { useLayoutEffect, useState,useRef, useEffect } from 'react'
import { HomeIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline'
import SearchProducts from './SearchProducts';
import { useParams } from "next/navigation"
import FilterSidebar from '@/components/FilterSidebar';
import categoryDataHandler from '@/app/api/mainCategory';
import Loading from '@/components/Loading';
import SearchMSidebar from '../Mobile-Interface/SearchMSidebar';
import searchProductHandler, { searchFilteredHandler } from '@/app/api/search';
import { trackSearch } from '@/Helpers/analytics';
interface categories{
    categoryid: number;
    name: string;
};
interface Color {
  colorid:number;
  name: string;
  colorname: string;
  colorclass: string;
}

interface Size {
  sizeid:number;
  name: string;
  sizename:string;
  instock: boolean;
}
interface ProductImage {
  imageid: number;
  imglink: string;
  imgalt: string;
}
  
  // Interface for products
interface Product {
  productid: number;
  title: string;
  category: string;
  price: string;
  discount: string;
  stars: number;
  isnew: boolean;
  issale: boolean;
  isdiscount: boolean;
  colors: Color[]; // assuming colors is an array of strings
  sizes: Size[];  // assuming sizes is an array of strings
  reviewCount: number;
  images: ProductImage;
}
const Search = () => {
    const categoryCapture = useParams();
    const specificCategory:any = categoryCapture.productName;
    const currDirectory = ['Search',specificCategory];
    const [loading, setloading] = useState(true)
    const productsData = useRef<Product[]>([]);
    const dataChecked = useRef(false);
    const [clear, setClear] = useState(false);
    const [failed, setFailed] = useState(false);
    const [isMenu, setIsMenu] = useState(false);
    async function filterSubmit(e:any){
      e.preventDefault();
      productsData.current = [];
      dataChecked.current = false;
      setFailed(false);
      setloading(true);
      const values = {
        minPrice:e.target.pricefrom.value,
        maxPrice:e.target.priceto.value,
        rating:e.target.rating.value
      }
      const response = await searchFilteredHandler({productName:specificCategory,minPrice:values.minPrice,maxPrice:values.maxPrice,rating:values.rating});
      switch (response.status) {
        case 200:
          productsData.current = response.data.data;
          dataChecked.current = true;
          setloading(false);
          break;
        default:
          dataChecked.current = true;
          setFailed(true);
          setloading(false);
          break;
      }
    }
    async function fetchData(){
      if(productsData.current.length != 0) productsData.current=[];
      if(!loading) setloading(true);
      setFailed(false);
        const response = await searchProductHandler({productName:specificCategory});
        switch (response.status) {
            case 200:
                if(response.data.data.length > 0) productsData.current = response.data.data;
                dataChecked.current = true;
                setloading(false);
                break;
            default:
                dataChecked.current = true;
                setFailed(true);
                setloading(false);
                break;
        }
    }
    function toggleClear(){
      setClear(!clear);
    }
    useLayoutEffect(() => {
      fetchData();
      // What was searched for, for the pixels (the server logs its own copy for Search insights).
      if (specificCategory) trackSearch(specificCategory.split('-').join(' '));
    }, [clear]);
    const formatedName = specificCategory.split('-').join(' ');
  return (
    <>
    <SearchMSidebar isMenu={isMenu} setIsMenu={setIsMenu} dataChecked={dataChecked.current} filterSubmit={filterSubmit} toggleClear={toggleClear} />
    <section className='flex flex-col gap-6'>
        {/* <CategoryBanner banners={filterOut[0]}/> */}
        <div className='flex items-center gap-5'>
            <HomeIcon width={35}/>
            {currDirectory.map((each,index)=>
            <div className='flex gap-5' key={index}>
                <ChevronDoubleRightIcon width={20}/>
                <p className='font-medium capitalize'>{each===specificCategory ? formatedName : each}</p>
            </div>
            )}
        </div>
        <button
        onClick={()=>setIsMenu(true)}
            className="rounded-full lg:hidden px-2 py-2 border-2 font-semibold text-md text-primary-700 whitespace-nowrap w-[200px] mx-auto text-center shadow-xs shadow-transparent transition-all duration-500 hover:bg-primary-500 hover:text-white">Filter Products</button>
        <section className='flex'>
            <div className='relative ml-4'>
            <FilterSidebar dataChecked={dataChecked.current} filterSubmit={filterSubmit} toggleClear={toggleClear} mobileMode={false}/>
            </div>
            {failed
              ? <div role='alert' className='mx-auto my-10 text-center'>
                  <p className='font-medium'>We couldn&rsquo;t load the results.</p>
                  <button onClick={toggleClear} className='mt-3 rounded-lg border px-4 py-2 text-sm font-medium text-primary-700 hover:bg-gray-50'>Try again</button>
                </div>
              : <SearchProducts dataChecked={dataChecked.current} products={productsData.current} loading={loading}/>}
        </section>
    </section>
    </>
  )
}

export default Search;