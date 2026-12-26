import React, { useLayoutEffect, useState,useRef, useEffect } from 'react'
import Link from 'next/link';
import { HomeIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline'
import SubProducts from './SubProducts';
import { useParams } from "next/navigation"
import categoryDataHandler from '@/app/api/mainCategory';
import Loading from '@/components/Loading';
import subCategoryDataHandler from '@/app/api/subCategory';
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
const SubCategory = () => {
    const categoryCapture = useParams();
    // Route params arrive percent-encoded ("dress-%26-frock"); decode for display, re-encode for the API call.
    const decodeParam = (v:any) => { try { return decodeURIComponent(String(v)); } catch { return String(v); } };
    const specficMainCategory:string = decodeParam(categoryCapture.maincategory);
    const specificCategory:string = decodeParam(categoryCapture.subcategory);
    const [loading, setloading] = useState(true)
    const [error, setError] = useState<string|null>(null);
    const productsData = useRef<Product[]>([]);
    const dataChecked = useRef(false);
    const categoryID = useRef<number>(0);
    const [clear, setClear] = useState(false);
    async function fetchData(){
      setError(null);
      if(productsData.current.length != 0) productsData.current=[];
      if(!loading) setloading(true);
        const response = await subCategoryDataHandler(encodeURIComponent(specficMainCategory),encodeURIComponent(specificCategory));
        switch (response.status) {
            case 200:
                productsData.current = response.data.data;
                categoryID.current = response.data.categoryid;
                dataChecked.current = true;
                setloading(false);
                break;
            default:
                setError('Could not load products for this category. Please try again in a moment.');
                setloading(false);
                break;
        }
    }
    function toggleClear(){
      setClear(!clear);
    }
    useLayoutEffect(() => {
      fetchData();
    }, [clear, specficMainCategory, specificCategory]);
    const formatedName = specificCategory.split('-').join(' ');
  return (
    <>
    <section className='flex flex-col gap-6 min-h-[1000px]'>
        {/* <CategoryBanner banners={filterOut[0]}/> */}
        <nav aria-label='Breadcrumb' className='flex items-center gap-5'>
            <Link href='/' aria-label='Home'><HomeIcon width={35}/></Link>
            <div className='flex gap-5'>
                <ChevronDoubleRightIcon width={20}/>
                <Link href='/categories' className='font-medium'>Categories</Link>
            </div>
            <div className='flex gap-5'>
                <ChevronDoubleRightIcon width={20}/>
                <Link href={`/categories/${encodeURIComponent(specficMainCategory)}`} className='font-medium capitalize'>{specficMainCategory}</Link>
            </div>
            <div className='flex gap-5'>
                <ChevronDoubleRightIcon width={20}/>
                <p className='font-medium capitalize'>{formatedName}</p>
            </div>
        </nav>
        <section className='flex'>
            {error
              ? <div role="alert" className="flex flex-1 flex-col items-center gap-3 p-8 text-sm text-gray-700"><p>{error}</p><button onClick={fetchData} className="rounded-lg border border-primary-600 px-4 py-2 text-primary-700">Try again</button></div>
              : <SubProducts dataChecked={dataChecked.current} products={productsData.current} loading={loading}/>}
        </section>
    </section>
    </>
  )
}

export default SubCategory;