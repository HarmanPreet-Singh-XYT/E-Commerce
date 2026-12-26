import ProductGallery from './ProductGallery';
import { trackAddToCart, trackViewItem } from '@/Helpers/analytics';
import { recordView, RecentlyViewed } from '@/components/RecentlyViewed';
import React,{ useEffect, useLayoutEffect, useRef, useState } from 'react'
import Stars from './Stars'
import { ShoppingCartIcon, ReceiptRefundIcon, HeartIcon, BanknotesIcon, GlobeAltIcon } from '@heroicons/react/24/outline'
import { useAppDispatch,useAppSelector } from '@/app/hooks'
import { addItemToCart,addItemToWishlist } from '@/features/UIUpdates/CartWishlist'
import ReviewSection from './Product/ReviewSection'
import RelatedProducts, { type Related } from './Product/RelatedProducts'
import ProductNotFound from './Product/ProductNotFound'
import productDataHandler from '@/app/api/product'
import { useParams, useRouter } from 'next/navigation'
import Loading from '../Loading'
import Options from './Product/Options'
import ContactSeller from '../Messages/ContactSeller'
import { cartAddHandler,wishlistAddHandler } from '@/app/api/itemLists'
import userData from '@/controllers/userData'
import { useApp } from '@/Helpers/AccountDialog'
import ProductDialogs from './ProductDialogs'
import Link from 'next/link'
import { money } from '@/components/Admin/format'
import { Tab } from '@headlessui/react'
import { CompareButton } from '../Compare/CompareContext'
import RequestQuote from './Product/RequestQuote'
// Interface for individual reviews
interface Review {
  reviewid: number;
  userid: number;
  rating: number;
  title:string;
  comment: string;
  username: string;
  createdat: string;
  productstars:number;
  reply_text?: string | null;
  replied_at?: string | null;
}

// A grouped specification row from the admin product editor.
interface Spec {
  group: string | null;
  label: string;
  value: string;
}

// Interface for images in imgcollection
interface ProductImage {
  imageid: number;
  imglink: string;
  imgalt: string;
}

// Interface for sizes
interface ProductSize {
  sizeid: number;
  sizename: string;
  instock: boolean;
}

// Interface for colors
interface ProductColor {
  colorid: number;
  colorname: string;
  colorclass: string;
  instock?: boolean;
}

// Interface for categories
interface Categories {
  subcategory: string;
  maincategory: string;
}

// Main interface for the product
interface Product {
  productid:number,
  title: string;
  description: string;
  stock: number;
  discountedprice: string;
  price: string;
  stars: number;
  seller: string;
  sellerid?: number | null;
  sellerrating?: number | null;
  sellerreviews?: number;
  specs?: Spec[];
  preorder?: boolean;
  preorderrelease?: string | null;
  preorderdeposit?: number | null;
  priceonrequest?: boolean;
  brand?: string | null;
  brandslug?: string | null;
  finalsale?: boolean;
  returndays?: number;
  reviewcount: number;
  categories: Categories;
  imglink: string;
  imgalt: string;
  imgcollection: ProductImage[] | [];
  colors: ProductColor[] | [];
  sizes: ProductSize[] | [];
  /** Colour + size pairs with nothing left: [colorid, sizeid]. */
  soldOut?: [number, number][];
  related?: Related[];
  /** Pairings with their own selling price: [colorid, sizeid, price]. */
  variantPrices?: [number, number, number][];
  reviews: Review[] | [];
  ratingcounts?: Record<number, number>;
}
const defaultData = {
  productid:1,
  title: '',
  description: '',
  stock: 0,
  discountedprice: '',
  price: '',
  stars: 0,
  seller: '',
  reviewcount: 0,
  categories: {subcategory:'',maincategory:''},
  imglink: '',
  imgalt: '',
  imgcollection: [],
  colors: [],
  sizes: [],
  reviews: [],
}
const IDGenerator = ()=>{
  const ID = Math.round(Math.random() * 1000 * 1000 * 100);
  return ID;
}
const MAX_PER_ORDER = 9;
const DELIVERY_DAYS = Number(process.env.NEXT_PUBLIC_DELIVERY_DAYS) || 5;
const deliveryBy = () => { const d = new Date(); d.setDate(d.getDate() + DELIVERY_DAYS); return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); };
const ProductPage = () => {
  const { appState } = useApp();
  const router = useRouter();
  const isLogged = appState.loggedIn;
    const [btnLoading, setbtnLoading] = useState(false);
    // The sticky add-to-cart bar shows once the real buttons have scrolled off the top of the screen.
    const buyRowRef = useRef<HTMLDivElement>(null);
    const [stickyBar, setStickyBar] = useState(false);
    const [wishLoading, setWishLoading] = useState(false);
    const ref = useRef<any>(null);
    const colRef = useRef<string>('Default');
    const sizeRef = useRef<string>('Default');
    const totalQuantity = useRef<number>(1);
    const found = useRef<boolean>(true);
    const [selectedRating, setselectedRating] = useState<number>(1);
    const dataVar = useRef<Product>(defaultData);
    const [selectedReview, setselectedReview] = useState<null|Review>(null)
    const data = dataVar.current;
    const [selectedColor, setSelectedColor] = useState<ProductColor>({colorid:0,colorname:'Default',colorclass:'col_default'});
    const [selectedSize, setSelectedSize] = useState<ProductSize>({sizeid:0,sizename:'Default',instock:true});
    // What can really be bought: a size or colour is unavailable on its own account, or in the chosen pairing.
    const soldOutPairs = new Set((data.soldOut ?? []).map(([c, s]) => `${c}:${s}`));
    const pairOut = (colorid: number, sizeid: number) => soldOutPairs.has(`${colorid}:${sizeid}`);
    const sizesView = data.sizes.map(sz => ({ ...sz, instock: sz.instock && !pairOut(selectedColor.colorid, sz.sizeid) }));
    const colorsView = data.colors.map(c => ({ ...c, instock: c.instock !== false && (data.sizes.length === 0 || data.sizes.some(sz => sz.instock && !pairOut(c.colorid, sz.sizeid))) }));
    const colorOut = selectedColor.colorid !== 0 && colorsView.find(c => c.colorid === selectedColor.colorid)?.instock === false;
    // The price of the chosen colour + size (some pairings cost more), else the product's own.
    const pairPrice = (data.variantPrices ?? []).find(([c, z]) => c === selectedColor.colorid && z === selectedSize.sizeid)?.[2];
    const shownPrice = pairPrice !== undefined ? pairPrice : parseFloat(data.discountedprice);
    const sizeOut = selectedSize.sizeid !== 0 && sizesView.find(sz => sz.sizeid === selectedSize.sizeid)?.instock === false;
    // Changing colour can leave the chosen size sold out in that colour: move to one that is available.
    useEffect(() => {
      if (sizeOut) { const next = sizesView.find(sz => sz.instock); if (next) setSelectedSize(next); }
    }, [sizeOut, selectedColor.colorid]);
    const [selectedImage, setselectedImage] = useState({imgLink:'',imgAlt:''});
    const [quantity, setQuantity] = useState<number>(1);
    const [tabIndex, setTabIndex] = useState(0);
    const priceOnRequest = data.priceonrequest === true;
    const preorder = data.preorder === true;
    const buyable = data.stock > 0 || preorder;
    // #specs / #reviews from another page opens the matching tab; the rest of the page behaves as before.
    useEffect(() => {
      const h = typeof window !== 'undefined' ? window.location.hash : '';
      if (h === '#specs') setTabIndex(1); else if (h === '#reviews') setTabIndex(2);
    }, []);
    // Specifications grouped by their heading (the product editor lets admins group rows).
    const specGroups = (() => {
      const m = new Map<string, Spec[]>();
      for (const s of data.specs ?? []) {
        const key = s.group?.trim() || 'Details';
        const list = m.get(key) ?? [];
        list.push(s);
        m.set(key, list);
      }
      return [...m.entries()];
    })();
    const [wishPrompt, setWishPrompt] = useState(false);
    const [notice, setNotice] = useState<{kind:'ok'|'error',text:string}|null>(null);
    const params = useParams<{ productID: string }>()
    const [dataChecked, setdataChecked] = useState<boolean>(false);
    useEffect(() => {
      const el = buyRowRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      const io = new IntersectionObserver(([e]) => setStickyBar(!e.isIntersecting && e.boundingClientRect.top < 0));
      io.observe(el);
      return () => io.disconnect();
    }, [dataChecked, found.current]);
    const [loading, setloading] = useState<boolean>(false);
    // Report the product view once the data has arrived, and again when the selected
    // variant changes (that is what "viewed this variant" means to a pixel).
    useEffect(() => {
      if (!dataChecked || !data.productid || priceOnRequest) return;
      trackViewItem({ productid: data.productid, title: data.title, price: shownPrice, quantity: 1, colorid: selectedColor.colorid || null, sizeid: selectedSize.sizeid || null });
      // Recently viewed lives in the browser only; it is a convenience, not tracking.
      recordView({ productid: data.productid, title: data.title, price: shownPrice, imglink: data.imglink || null, imgalt: data.imgalt || null });
    }, [dataChecked, data.productid, selectedColor.colorid, selectedSize.sizeid]);
    const [dialogType, setdialogType] = useState<null|string>(null)
    const [, setRefreshTick] = useState(0)
    const dispatch = useAppDispatch();
    const { grabUserData } = userData();
    const defaultAccount = useAppSelector((state) => state.userState.defaultAccount)
    const listID = {cartItemID:IDGenerator(),wishlistItemID:IDGenerator()};
    let cartItemData = {
      cartItemID:listID.cartItemID,
      productID:data.productid,
      productImg:data.imglink,
      productAlt:data.imgalt,
      productName:data.title,
      productPrice:shownPrice,
      productColor:colRef.current,
      productSize:sizeRef.current,
      colorID:selectedColor.colorid,
      sizeID:selectedSize.sizeid,
      quantity: quantity,
    };
    let wishlistItem = {
      wishlistItemID:listID.wishlistItemID,
      productID:data.productid,
      productImg:data.imglink,
      productAlt:data.imgalt,
      productName:data.title,
      productPrice:parseFloat(data.discountedprice),
    };
    async function dataRequest(){
      const response = await productDataHandler({productID:params.productID});
      
      switch (response.status) {
        case 200:
        dataVar.current = response.data.data;
        if(response.data.data != undefined) totalQuantity.current = response.data.data.stock > 0 ? response.data.data.stock : MAX_PER_ORDER;
        setdataChecked(true);
        break;
        default:
          // 404 (gone/archived) or a server error: show the not-found state rather than spinning forever.
          found.current = false;
          setdataChecked(true);
          break;
        }
      }
    async function setUpData(){
      if(data != undefined){
        const firstColor = colorsView.find(c => c.instock) ?? data.colors[0];
        const firstSize = data.sizes.find(sz => sz.instock) ?? data.sizes[0];
        data.colors.length > 0 && setSelectedColor(firstColor);
        data.sizes.length > 0 && setSelectedSize(firstSize);
        setselectedImage({imgLink:data.imglink,imgAlt:data.imgalt})
        if(data.sizes.length > 0 && data.colors.length > 0){
          cartItemData.productColor = firstColor.colorname;
          cartItemData.productSize = firstSize.sizename;
        }
      }
    };
    async function dataInitializer(){
      !dataChecked && await dataRequest();
      dataChecked && await setUpData();
    }
    useLayoutEffect(() => {
      dataInitializer();
    }, [dataChecked])
    
    const changeValue = (action:string)=>{
      switch (action) {
        case 'increase':
          if(quantity >= totalQuantity.current) setNotice({kind:'error',text:`Only ${totalQuantity.current} in stock.`});
          else if(quantity >= MAX_PER_ORDER) setNotice({kind:'error',text:`You can order up to ${MAX_PER_ORDER} of this item at a time.`});
          else setQuantity(quantity+1);
          break;
        case 'decrease':
          quantity>1 && setQuantity(quantity-1);
          break;
      }
    }
    const handleClick = () => {
      ref.current?.scrollIntoView({behavior: 'smooth'});
    };
    function percentageDifference(a:number, b:number) {
      const difference = Math.abs(a - b);
      const average = (a + b) / 2;
      const percentageDiff = (difference / average) * 100;
      return Math.round(percentageDiff);
    }
    async function itemStateUpdate(key:string){
      if(key==='cart') setbtnLoading(true);
      setNotice(null);
      switch (key) {
        case 'cart':
        if(colorOut){ setNotice({kind:'error',text:'That colour is sold out. Please choose another.'}); setbtnLoading(false); return; }
        if(sizeOut){ setNotice({kind:'error',text:'That size is out of stock. Please choose another.'}); setbtnLoading(false); return; }
        if(isLogged){
          const added = await cartAddHandler({cartItemID:listID.cartItemID,userID:defaultAccount.userID,productID:data.productid,productPrice:shownPrice,colorID:selectedColor.colorid,sizeID:selectedSize.sizeid,quantity});
          if(added.status !== 200){
            setNotice({kind:'error',text:(added as any).data?.error ?? 'We could not add this to your cart. It may be out of stock.'});
            setbtnLoading(false);
            return;
          }
          await grabUserData(); // pick up the server's row ids so +/- and remove hit the right line
        }else{
          dispatch(addItemToCart({...cartItemData,productColor:selectedColor.colorname,productSize:selectedSize.sizename}));
        }
        setNotice({kind:'ok',text:`Added ${quantity > 1 ? quantity + ' x ' : ''}${data.title} to your cart.`});
        trackAddToCart({ productid: data.productid, title: data.title, price: shownPrice, quantity, colorid: selectedColor.colorid || null, sizeid: selectedSize.sizeid || null });
        setbtnLoading(false)
          break;
        case 'wishlist':
        setbtnLoading(false);
        if(!isLogged){ setWishPrompt(true); return; }
        setWishLoading(true);
        const saved = await wishlistAddHandler({wishlistItemID:listID.wishlistItemID,userID:defaultAccount.userID,productID:data.productid});
        setWishLoading(false);
        if(saved.status !== 200){ setNotice({kind:'error',text:(saved as any).data?.error ?? 'We could not save this to your wishlist. Please try again.'}); return; }
        await grabUserData(); // pick up the server's wishlist row ids so remove/move hit the right line
        dispatch(addItemToWishlist(wishlistItem));
        setNotice({kind:'ok',text:'Added to your wishlist.'});
          break;
      }
    }
    function categoryLink(maincategory?:string|null,category?:string|null){
      if(!maincategory || !category) return '/'; // uncategorised product: nowhere more specific to go
      const splitCat = category.split(' ').join('-');
      return `/sub-category/${maincategory}/${splitCat}`
    }
    return (
      <>
      {loading && <div className='w-full h-[500px]'>{loading && <div className='absolute left-0 right-0 top-[30%] z-50'><Loading/></div>}</div> }
      <ProductDialogs dialogType={dialogType} setdialogType={setdialogType} setloading={setloading} productID={data.productid} selectedReview={selectedReview} selectedRating={selectedRating} setselectedRating={setselectedRating} onReviewsChanged={async () => { await dataRequest(); setRefreshTick(t => t + 1); }}/>
    <div className='flex flex-col gap-5 border-t w-full'>
      {!dataChecked && <Loading/>}
      {(dataChecked && data!=undefined) && <>{found.current && <>
      <div className='flex items-center flex-col justify-center'>
            <div className='w-[80%] mb-5 mt-5'>
                {data.categories.maincategory && data.categories.subcategory && (
                  <nav aria-label='Breadcrumb' className='flex flex-wrap items-center gap-2'>
                    <Link href='/' className='hover:underline'>Home</Link>
                    <span aria-hidden>&gt;</span>
                    <Link href={`/categories/${encodeURIComponent(data.categories.maincategory)}`} className='hover:underline'>{data.categories.maincategory}</Link>
                    <span aria-hidden>&gt;</span>
                    <Link href={categoryLink(data.categories.maincategory, data.categories.subcategory)} className='hover:underline'>{data.categories.subcategory}</Link>
                  </nav>
                )}
            </div>
        </div>
        <div className='flex justify-center gap-10 flex-col items-center lg:flex-row'>
            <ProductGallery
                images={data.imgcollection}
                selected={{imglink: selectedImage.imgLink || data.imglink, imgalt: selectedImage.imgAlt || data.imgalt}}
                onSelect={img => setselectedImage({imgLink: img.imglink, imgAlt: img.imgalt})} />
            <div className='flex flex-col gap-5 border py-10 px-10 max-w-[90%] rounded-xl lg:max-w-[50%] w-auto'>
                <div className='border-b pb-5 mb-2'>
                    {data.brand && data.brandslug && <p className='text-sm uppercase tracking-wide'><Link href={`/brands/${data.brandslug}`} className='text-primary-700 hover:underline'>{data.brand}</Link></p>}
                    <h1 className='text-3xl max-w-[600px] font-medium'>{data.title}</h1>
                    {data.seller && (data.sellerid ? <p className='text-silver'>Sold by <Link href={`/sellers/${data.sellerid}`} className='hover:underline'>{data.seller}</Link>
                      {data.sellerrating != null && <span className='ml-2 text-amber-600'><span aria-hidden>&#9733;</span> {Number(data.sellerrating).toFixed(1)} <span className='text-gray-400'>({data.sellerreviews ?? 0})</span></span>}
                    </p> : <p className='text-silver'>Sold by {data.seller}</p>)}
                    {data.sellerid && <ContactSeller sellerId={data.sellerid} productId={data.productid} subject={`Question about ${data.title}`.slice(0, 200)} />}
                    <div className="flex items-center">
                        <p className='mr-1 text-sm'>{data.stars}</p>
                        <Stars stars={data.stars}/>
                        <button onClick={handleClick} className="ml-3 text-sm font-medium text-primary-700 hover:text-primary-500">
                            {data.reviewcount} reviews
                        </button>
                    </div>
                </div>
                {priceOnRequest
                  ? <p className='text-2xl font-semibold'>Price on request</p>
                  : <div className='flex gap-5 items-center'>
                      <p className='font-bold text-3xl'>{money(shownPrice)}</p>
                      {shownPrice < parseFloat(data.price) && <>
                        <p className='line-through'>{money(data.price)}</p>
                        <p className='text-yellow-500'>{percentageDifference(shownPrice,parseFloat(data.price))}% off</p>
                      </>}
                    </div>}
                {priceOnRequest
                  ? <p role='status' className='text-gray-600'>Ask us for a price below and we will email you an offer.</p>
                  : data.stock <= 0
                    ? preorder
                      ? <p role='status' className='text-primary-700'><span className='font-semibold'>Available to pre-order</span>{data.preorderrelease ? ` · releases ${new Date(data.preorderrelease).toLocaleDateString()}` : ''}{data.preorderdeposit != null && data.preorderdeposit < 100 ? ` · ${data.preorderdeposit}% deposit today` : ''}</p>
                      : <p role='status' className='text-red-600'><span className='font-semibold'>Out of stock</span>: this item is currently unavailable.</p>
                    : data.stock <= 5
                      ? <p role='status' className='text-amber-600'><span className='font-semibold'>Only {data.stock} left</span>: order soon. Dispatch in {DELIVERY_DAYS} working days</p>
                      : <p><span className='font-semibold'>In stock</span>: Dispatch in {DELIVERY_DAYS} working days</p>}
                <div className='flex gap-10 items-center'>
                    <p>Quantity</p>
                    <div className='flex items-center justify-center rounded-xl bg-gray-100'>
                        <button type='button' aria-label='Decrease quantity' onClick={()=>changeValue('decrease')} className='w-[50px] text-4xl bg-gray-100 rounded-l-lg'>-</button>
                        <p className='bg-gray-100 w-[20px]'>{quantity}</p>
                        <button type='button' aria-label='Increase quantity' onClick={()=>changeValue('increase')} className='w-[40px] text-4xl bg-gray-100 rounded-r-lg'>+</button>
                    </div>
                    
                </div>
                {/*  */}
                  <Options sizes={sizesView} colors={colorsView} selectedColor={selectedColor} setSelectedColor={setSelectedColor} selectedSize={selectedSize} setSelectedSize={setSelectedSize} colRef={colRef} sizeRef={sizeRef} cartItemData={cartItemData}/>
                {/*  */}
                {priceOnRequest
                  ? <RequestQuote productId={data.productid} suggestedQty={quantity} />
                  : <div ref={buyRowRef} className='flex gap-5'>
                      <button disabled={btnLoading || !buyable} onClick={()=>itemStateUpdate('cart')} className='w-[200px] h-[50px] bg-yellow-400 rounded-lg hover:border-yellow-400 hover:border-2 hover:bg-white transition-colors duration-300 font-semibold'>
                      {btnLoading ? <div className="relative"><div className=''>
          <div className='shadow-sm rounded-xl w-[120px] mx-auto'>
              <div className="border-gray-300 my-auto mx-auto h-8 w-8 animate-spin rounded-full border-8 border-t-primary-600" />
          </div>
          
      </div></div> : !buyable ? "SOLD OUT" : preorder && data.stock <= 0 ? "PRE-ORDER" : "ADD TO CART"}
                        </button>
                      <button disabled={!buyable || sizeOut || colorOut} onClick={()=>router.push(`/checkout/${data.productid}/${selectedSize.sizeid}/${selectedColor.colorid}?qty=${quantity}`)} className='w-[200px] h-[50px] rounded-lg font-semibold border-yellow-400 hover:bg-yellow-400 transition-colors duration-300 border-2'>{preorder && data.stock <= 0 ? 'PRE-ORDER NOW' : 'BUY NOW'}</button>
                  </div>}
                {notice && <p role={notice.kind==='error'?'alert':'status'} className={`text-sm ${notice.kind==='error'?'text-red-600':'text-green-600'}`}>{notice.text}</p>}
                <div className='flex gap-10 text-silver text-sm border-b pb-10'>
                    <button disabled={wishLoading} onClick={()=>itemStateUpdate('wishlist')} className='flex hover:text-yellow-400 transition-colors duration-300 items-center gap-1 cursor-pointer'>
                        <HeartIcon width={25}/>
                        <div>{wishLoading ? 'Saving…' : "Add to wishlist"}</div>
                    </button>
                    <CompareButton productId={data.productid} className='h-fit' />
                    {wishPrompt && <p role='status' className='text-sm text-gray-700'>Sign in to save favourites. <Link href='/sign-in' className='font-semibold text-primary-700 underline'>Sign in</Link></p>}
                    <Link href={categoryLink(data.categories.maincategory,data.categories.subcategory)} className='flex hover:text-yellow-400 transition-colors duration-300 items-center gap-1 cursor-pointer'>
                        <GlobeAltIcon width={25}/>
                        <p>Find alternate products</p>
                    </Link>
                </div>
                {/* <p className='font-semibold mt-5'>Eligible for Delivery?</p>
                <div className='flex items-center gap-10 text-sm'>
                    <input className='bg-gray-100 w-[200px] h-[35px] rounded-md' type='number'/>
                    <p>The product is deliverable to this pincode</p>
                </div> */}
                <div className='flex gap-4 flex-wrap mb-10 border-b pb-5 text-sm'>
                    <div className='flex gap-2'>
                        <div className='bg-yellow-300 rounded-full px-2 py-2'>
                        <ShoppingCartIcon width={30}/>
                        </div>
                        <p className='w-[135px]'>Get it by {deliveryBy()}</p>
                    </div>
                    <div className='flex gap-2'>
                        <div className='bg-yellow-300 rounded-full px-2 py-2'>
                        <ReceiptRefundIcon width={30}/>
                        </div>
                        <p className='w-[135px]'>{data.finalsale ? 'Final sale: cannot be returned' : data.returndays === undefined ? 'Easy returns available' : data.returndays > 0 ? `Returns within ${data.returndays} days of delivery` : 'This item cannot be returned'}</p>
                    </div>
                    <div className='flex gap-1'>
                        <div className='bg-yellow-300 rounded-full px-2 py-2'>
                        <BanknotesIcon width={30}/>
                        </div>
                        <p className='w-[135px]'>Cash on delivery available</p>
                    </div>
                </div>
            </div>
        </div>
        <div ref={ref} className='w-full px-2 md:px-6'>
          <Tab.Group selectedIndex={tabIndex} onChange={(i) => { setTabIndex(i); const h = ['#description', '#specs', '#reviews'][i]; if (typeof window !== 'undefined') window.history.replaceState(null, '', h); }}>
            <Tab.List className='flex flex-wrap gap-1 border-b' aria-label='Product information'>
              {['Description', 'Specifications', `Reviews (${data.reviewcount})`].map((label, i) => (
                <Tab key={label} className={({ selected }) => `rounded-t-lg px-4 py-2 text-sm font-medium outline-hidden ${selected ? 'border-b-2 border-primary-600 text-primary-700' : 'text-gray-600 hover:text-gray-900'}`}>
                  {label}{i === 1 && (data.specs?.length ?? 0) === 0 ? '' : ''}
                </Tab>
              ))}
            </Tab.List>
            <Tab.Panels className='py-6'>
              <Tab.Panel>
                <p className='max-w-3xl whitespace-pre-line leading-7 text-gray-700'>{data.description || 'No description provided.'}</p>
              </Tab.Panel>
              <Tab.Panel>
                {(data.specs?.length ?? 0) === 0
                  ? <p className='text-sm text-gray-500'>No specifications have been added for this product yet.</p>
                  : <div className='max-w-3xl space-y-6'>
                      {specGroups.map(([group, rows]) => (
                        <section key={group}>
                          <h3 className='mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500'>{group}</h3>
                          <dl className='divide-y divide-gray-100 rounded-lg border'>
                            {rows.map((s, i) => (
                              <div key={`${s.label}-${i}`} className='grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-3'>
                                <dt className='text-sm text-gray-500'>{s.label}</dt>
                                <dd className='break-words text-sm text-gray-900 sm:col-span-2'>{s.value}</dd>
                              </div>
                            ))}
                          </dl>
                        </section>
                      ))}
                    </div>}
              </Tab.Panel>
              <Tab.Panel>
                <ReviewSection data={data.reviews} setdialogType={setdialogType} setloading={setloading} reviewCount={data.reviewcount} setselectedReview={setselectedReview} setselectedRating={setselectedRating} allReview={false} productID={data.productid} ratingCounts={data.ratingcounts}/>
              </Tab.Panel>
            </Tab.Panels>
          </Tab.Group>
          <RelatedProducts items={data.related} />
          <RecentlyViewed excludeId={data.productid} />
        </div></>
        }</>}
        {(dataChecked && found.current && !priceOnRequest && stickyBar) && (
          <div role='region' aria-label='Quick add to cart' className='fixed inset-x-0 bottom-14 z-30 border-t bg-white/95 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur lg:bottom-0'>
            <div className='mx-auto flex max-w-5xl items-center gap-4 px-4 py-3'>
              <img src={selectedImage.imgLink || data.imglink} alt='' className='hidden h-12 w-12 rounded-md border object-contain bg-white sm:block' />
              <div className='min-w-0 flex-1'>
                <p className='truncate text-sm font-medium text-gray-900'>{data.title}</p>
                <p className='text-sm text-gray-600'>{money(shownPrice)}{[selectedColor.colorname, selectedSize.sizename].filter(x => x && x !== 'Default').length > 0 && <span> · {[selectedColor.colorname, selectedSize.sizename].filter(x => x && x !== 'Default').join(' / ')}</span>}</p>
              </div>
              <button disabled={btnLoading || !buyable} onClick={()=>itemStateUpdate('cart')} className='h-[44px] shrink-0 rounded-lg bg-yellow-400 px-6 text-sm font-semibold hover:bg-yellow-300 transition-colors disabled:opacity-60'>
                {btnLoading ? 'ADDING…' : !buyable ? 'SOLD OUT' : preorder && data.stock <= 0 ? 'PRE-ORDER' : 'ADD TO CART'}
              </button>
            </div>
          </div>
        )}
        {(dataChecked && !found.current) && <ProductNotFound/>}
    </div>
    </>
  )
}

export default ProductPage