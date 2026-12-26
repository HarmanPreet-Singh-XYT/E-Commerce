import React, { useLayoutEffect, useState,useRef, useEffect } from 'react'
import Link from 'next/link';
import { HomeIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline'
import SearchProducts from './SearchProducts';
import { useParams } from "next/navigation"
import categoryDataHandler from '@/app/api/mainCategory';
import Loading from '@/components/Loading';
import searchProductHandler from '@/app/api/search';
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
    // The route param arrives percent-encoded ("red%20shirt"); decode it for display.
    let specificCategory:any = categoryCapture.productName;
    try { specificCategory = decodeURIComponent(String(specificCategory)); } catch {}
    const [loading, setloading] = useState(true)
    const productsData = useRef<Product[]>([]);
    const dataChecked = useRef(false);
    const [clear, setClear] = useState(false);
    const [failed, setFailed] = useState(false);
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
    }, [clear, specificCategory]);
    const formatedName = specificCategory.split('-').join(' ');
  return (
    <>
    <section className='flex flex-col gap-6'>
        {/* <CategoryBanner banners={filterOut[0]}/> */}
        <nav aria-label='Breadcrumb' className='flex items-center gap-5'>
            <Link href='/' aria-label='Home'><HomeIcon width={35}/></Link>
            <div className='flex gap-5'>
                <ChevronDoubleRightIcon width={20}/>
                <p className='font-medium'>Search</p>
            </div>
            <div className='flex gap-5'>
                <ChevronDoubleRightIcon width={20}/>
                <p className='font-medium capitalize'>{formatedName}</p>
            </div>
        </nav>
        <section className='flex'>
            {failed
              ? <div role='alert' className='mx-auto my-10 text-center'>
                  <p className='font-medium'>We couldn&rsquo;t load the results.</p>
                  <button onClick={toggleClear} className='mt-3 rounded-lg border px-4 py-2 text-sm font-medium text-primary-700 hover:bg-gray-50'>Try again</button>
                </div>
              : <SearchProducts dataChecked={dataChecked.current} products={productsData.current} loading={loading} query={specificCategory}/>}
        </section>
    </section>
    </>
  )
}

export default Search;