import React, { useLayoutEffect, useState,useRef, useEffect } from 'react'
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
    const currDirectory = ['Categories',specficMainCategory,specificCategory];
    const [loading, setloading] = useState(true)
    const productsData = useRef<Product[]>([]);
    const dataChecked = useRef(false);
    const categoryID = useRef<number>(0);
    const [clear, setClear] = useState(false);
    async function fetchData(){
      if(productsData.current.length != 0) productsData.current=[];
      if(!loading) setloading(true);
        const response = await subCategoryDataHandler(encodeURIComponent(specficMainCategory),encodeURIComponent(specificCategory));
        switch (response.status) {
            case 200:
                if(response.data.data.length > 0) {productsData.current = response.data.data;categoryID.current = response.data.categoryid;}
                dataChecked.current = true;
                setloading(false);
                break;
            default:
                break;
        }
    }
    function toggleClear(){
      setClear(!clear);
    }
    useLayoutEffect(() => {
      fetchData();
    }, [clear]);
    const formatedName = specificCategory.split('-').join(' ');
  return (
    <>
    <section className='flex flex-col gap-6 min-h-[1000px]'>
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
        <section className='flex'>
            <SubProducts dataChecked={dataChecked.current} products={productsData.current} loading={loading}/>
        </section>
    </section>
    </>
  )
}

export default SubCategory;