import { imgProps } from '@/Helpers/images';
import { money, percentOff } from '@/components/Admin/format';
import { ListToolbar, Pager, useProductList } from '../ProductUi/ListControls';
import React, { useState } from 'react';
import Quickview from '../ProductUi/Quickview';
import Stars from '../ProductUi/Stars';
import NoProduct from './NoProduct';
import Loading from '../Loading';
import Link from 'next/link';
import { CompareButton } from '../Compare/CompareContext';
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
  brand?: string | null;
  price: string;
  discount: string;
  stock?: number;
  stars: number;
  isnew: boolean;
  issale: boolean;
  isdiscount: boolean;
  colors: Color[]; // assuming colors is an array of strings
  sizes: Size[];  // assuming sizes is an array of strings
  reviewCount: number;
  images: ProductImage;
}
const defaultProduct: Product = {
  productid: 0,
  title: "",
  category: "",
  price: "0.00",
  discount: "0.00",
  stars: 0,
  isnew: false,
  issale: false,
  isdiscount: false,
  colors: [],
  sizes: [],
  reviewCount: 0,
  images: {
      imageid: 0,
      imglink: "",
      imgalt: ""
  }
};
const ProductCard = ({ product }:{ product:Product }) => {
  const [isHovered, setIsHovered] = useState(false);
  const [productData, setproductData] = useState(defaultProduct);
  const [open, setOpen] = useState(false);
  const off = percentOff(product.price, product.discount);
  return (
    <div className='group relative flex flex-col rounded-xl border p-1 overflow-hidden transition-shadow duration-300 hover:shadow-lg lg:max-h-[400px]'
      onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => setIsHovered(false)}>
      <Quickview open={open} setOpen={setOpen} product={productData} />
      {product.issale && (
        <div className="absolute top-2 -left-8 bg-black text-white px-10 py-1 z-10 rotate-320 text-[12px] uppercase rounded-sm">
          SALE
        </div>
      )}
      {product.isnew && (
        <div className={`absolute ${product.issale ? 'top-10' : 'top-2'} -left-8 bg-primary-600 text-white px-10 py-1 z-10 rotate-320 text-[12px] uppercase rounded-sm`}>
          New
        </div>
      )}
      {product.isdiscount && off > 0 && (
        <div className="absolute top-2 left-2 bg-green-500 text-white px-2 text-md uppercase rounded-sm">
          {off}% off
        </div>
      )}
      {product.stock !== undefined && product.stock <= 0 && (
        <div className="absolute top-2 right-2 bg-gray-800 text-white px-2 py-0.5 z-10 text-xs uppercase rounded-sm">Sold out</div>
      )}
      <div className={`relative mb-1 transition-transform duration-300 ${isHovered && 'scale-105'}`}>
        <img className='w-full min-h-[150px]' {...imgProps(product.images.imglink, '(min-width:1280px) 220px, (min-width:640px) 25vw, 50vw')} alt={product.title} />
        <button
          type="button"
          className='absolute bottom-2 left-1/2 rounded-xl transform -translate-x-1/2 w-[100px] h-[30px] flex items-center justify-center bg-black/50 text-white text-xs uppercase transition-opacity duration-300 md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-visible:opacity-100'
          onClick={() => {setOpen(true);setproductData(product)}}>
          Quickview
        </button>
      </div>
      <div className='pl-4 pr-4 flex flex-col gap-2'>
        <Link href={`/product/${product.productid}`}><p className='text-[14px] text-primary-700'>{product.category}</p></Link>
        <Link href={`/product/${product.productid}`}><p className='tracking-[1px] text-silver hover:text-davysilver'>{product.title}</p></Link>
        <div className='flex items-center gap-2'>
          <Stars stars={product.stars}/>
          {product.reviewCount > 0 && <p className=' text-silver'>{product.reviewCount}</p>}
        </div>
        <div className='flex items-center justify-between gap-4 mb-5'>
          <div className='flex items-center gap-4'>
            <p className='font-bold text-[18px]'>{money(product.discount)}</p>
            {off > 0 && <p className='line-through'>{money(product.price)}</p>}
          </div>
          <CompareButton productId={product.productid} />
        </div>
      </div>
    </div>
  );
};

const CategoryProducts = ({ dataChecked,products,loading }:{ dataChecked:boolean,products:Product[],loading:boolean }) => {
  const list = useProductList(products);
  return (
    <div className='sm:ml-4 ml-auto mr-auto pb-8 max-w-[980px] flex flex-col flex-1'>
      <ListToolbar
        total={list.total} sort={list.sort} setSort={list.setSort} filters={list.filters} setFilters={list.setFilters} all={list.all} brands={list.brands} facets={list.facets}
      />
      <div className='mt-8 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5'>
      {loading && <div className='w-full h-[300px]'>{loading && <div className='absolute left-0 right-0 top-0 z-50'><Loading/></div>}</div> }
        {(dataChecked && products.length === 0) && <NoProduct/>}
        {(dataChecked && products.length > 0 && list.total === 0) && <p role="status" className="py-10 text-gray-600">No products match these filters. Try widening them.</p>}
        {dataChecked && list.visible.map((each, index) => (
          <ProductCard key={index} product={each} />
        ))}
      </div>
      <Pager page={list.page} pages={list.pages} goTo={list.goTo}/>
    </div>
  );
}

export default CategoryProducts;
