import { imgProps } from '@/Helpers/images';
import { money, percentOff } from '@/components/Admin/format';
import React, { useLayoutEffect, useRef, useState } from 'react';
import Quickview from './ProductUi/Quickview';
import Stars from './ProductUi/Stars';
import NoProduct from './Search/NoProduct';
import Loading from './Loading';
import Link from 'next/link';
import { homeProductsDataHandler } from '@/app/api/homeData';
import { CompareButton } from './Compare/CompareContext';
import BoostBadge from './BoostBadge';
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
  maincategory:string;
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
  boosted?: boolean;
  boost_campaignid?: number | null;
}
const defaultProduct: Product = {
  productid: 0,
  title: "",
  category: "",
  maincategory:'',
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
  function categoryLink(maincategory:string,category:string){
    const splitCat = category.split(' ').join('-');
    return `/sub-category/${maincategory}/${splitCat}`
  }
  return (
    <div
      className='group relative flex flex-col border rounded-xl lg:max-h-[400px] sm:max-w-[220px] p-1 overflow-hidden transition-shadow duration-300 hover:shadow-lg'
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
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
      <div className={`relative transition-transform mb-1 duration-300 ${isHovered && 'scale-105'}`}>
        <img className='min-w-[200px] min-h-[210px]' {...imgProps(product.images.imglink, '(min-width:1280px) 220px, (min-width:640px) 25vw, 50vw')} alt={product.title} />
        <button
          type="button"
          className='absolute bottom-2 left-1/2 rounded-xl transform -translate-x-1/2 w-[100px] h-[30px] flex items-center justify-center bg-black/50 text-white text-sm uppercase transition-opacity duration-300 md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-visible:opacity-100'
          onClick={() => {setOpen(true);setproductData(product)}}>
          Quickview
        </button>
      </div>
      <div className='pl-4 pr-4 flex flex-col gap-2'>
        <Link href={categoryLink(product.maincategory,product.category)}><p className='text-[14px] text-primary-700'>{product.category}</p></Link>
        {product.boosted && product.boost_campaignid ? <BoostBadge campaignId={product.boost_campaignid} productId={product.productid} /> : null}
        <Link href={`/product/${product.productid}`}><p className='tracking-[1px] text-silver hover:text-davysilver'>{product.title}</p></Link>
        <div className='flex items-center gap-2'>
          <Stars stars={product.stars} reviews={product.reviewCount}/>
          {product.reviewCount > 0 && <p className=' text-silver'>{product.reviewCount}</p>}
        </div>
        <div className='flex mb-5 items-center justify-between gap-4'>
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

const Products = () => {
  const dataChecked = useRef(false);
  const products = useRef<Product[]>([]);
  const [loading, setloading] = useState(true);
  async function sync(){
    const res = await homeProductsDataHandler();
        switch (res.status) {
        case 200:
            products.current = res.data.data;
            dataChecked.current = true;
            setloading(false);
            break;
        default:
          dataChecked.current = true;
          setloading(false);
          break;
    }
  }
  useLayoutEffect(() => {
    sync();
  }, [])
  return (
    <div className='sm:ml-4 ml-auto mr-auto pb-8 max-w-[980px] flex flex-col flex-1'>
      <p className='border-b leading-[40px] tracking-wide font-semibold text-lg'>Products</p>
      <div className='flex flex-wrap mt-8 gap-5 justify-center xl:w-[980px] lg:w-[720px] max-w-[980px] flex-1 relative'>
      {loading && <div className='w-full h-[300px]'>{loading && <div className='absolute left-0 right-0 top-0 z-50'><Loading/></div>}</div> }
        {(dataChecked.current && products.current.length === 0) && <NoProduct/>}
        {dataChecked.current && products.current.map((each, index) => (
          <ProductCard key={index} product={each} />
        ))}
      </div>
    </div>
  );
}

export default Products;