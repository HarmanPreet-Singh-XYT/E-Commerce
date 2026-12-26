import { imgProps } from '@/Helpers/images';
import { money } from '@/components/Admin/format';
import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogPanel, Radio, RadioGroup, Transition, TransitionChild } from '@headlessui/react'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { useAppDispatch,useAppSelector } from '@/app/hooks'
import { addItemToCart } from '@/features/UIUpdates/CartWishlist'
import Link from 'next/link'
import { useApp } from '@/Helpers/AccountDialog'
import { cartAddHandler } from '@/app/api/itemLists'
import userData from '@/controllers/userData'
import { compareProducts } from '@/app/api/storefront'
import Stars from './Stars'
function classNames(...classes:string[]) {
  return classes.filter(Boolean).join(' ')
}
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
interface ProductCardProps {
  product: Product;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
}
const IDGenerator = ()=>{
  const ID = Math.round(Math.random() * 1000 * 1000 * 100);
  return ID;
}
export default function Quickview({ product, open, setOpen }: ProductCardProps) {
  // const [open, setOpen] = useState(false)
  const colRef = useRef<string>('Default');
  const sizeRef = useRef<string>('Default');
  const [btnLoading, setbtnLoading] = useState(false);
  const [error, setError] = useState<string|null>(null);
  const [added, setAdded] = useState(false);
  // Products without options have empty colour/size lists: fall back to the "no option" placeholder (id 0).
  const NO_COLOR = {colorid:0,name:'Default',colorname:'Default',colorclass:''};
  const NO_SIZE = {sizeid:0,name:'Default',sizename:'Default',instock:true};
  const [selectedColor, setSelectedColor] = useState(product.colors[0] ?? NO_COLOR);
  const [selectedSize, setSelectedSize] = useState(product.sizes.find(s => s.instock) ?? product.sizes[0] ?? NO_SIZE);
  // The card data carries no specs; fetch the top few when the dialog opens so shoppers can judge without leaving the list.
  const [specs, setSpecs] = useState<{ label: string; value: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    compareProducts([product.productid]).then(r => {
      if (!live || r.status !== 200) return;
      const found = r.data?.products?.[0];
      setSpecs(((found?.specs ?? []) as { label: string; value: string }[]).slice(0, 6).map(s => ({ label: s.label, value: s.value })));
    });
    return () => { live = false; };
  }, [open, product.productid]);
  const { appState } = useApp();
  const dispatch = useAppDispatch();
  const { grabUserData } = userData();
  const defaultAccount = useAppSelector((state) => state.userState.defaultAccount)
  const listID = {cartItemID:IDGenerator()};
  let cartItemData = {
    cartItemID:listID.cartItemID,
    productID:product.productid,
    productImg:product.images.imglink,
    productAlt:product.images.imgalt,
    productName:product.title,
    productPrice:parseFloat(product.discount) || 0,
    productColor:colRef.current,
    productSize:sizeRef.current,
    colorID:selectedColor.colorid,
    sizeID:selectedSize.sizeid,
    quantity: 1,
  };
  const isLogged = appState.loggedIn;
  const sizeSoldOut = product.sizes.length > 0 && !selectedSize.instock;
  const soldOut = (product.stock !== undefined && product.stock <= 0) || sizeSoldOut;
  async function addCart(){
    if (soldOut) return;
    setError(null);
    setAdded(false);
    setbtnLoading(true);
    if(isLogged){
      const added = await cartAddHandler({cartItemID:listID.cartItemID,userID:defaultAccount.userID,productID:product.productid,productPrice:parseFloat(product.discount),colorID:selectedColor.colorid,sizeID:selectedSize.sizeid,quantity:1});
      if (added.status !== 200) {
        setError((added as any).data?.error ?? 'We could not add this to your cart. It may be out of stock.');
        setbtnLoading(false);
        return;
      }
      await grabUserData(); // pick up the server's row ids so +/- and remove hit the right line
    }else{
      dispatch(addItemToCart({...cartItemData,productColor:selectedColor.colorname,productSize:selectedSize.sizename}));
    }
    setbtnLoading(false);
    setAdded(true);
  }
  useEffect(() => {
    setSelectedColor(product.colors[0] ?? NO_COLOR);
    setSelectedSize(product.sizes.find(s => s.instock) ?? product.sizes[0] ?? NO_SIZE);
    setError(null);
    setAdded(false);
  }, [open])
  
  return (
    <Transition show={open}>
      <Dialog className="relative z-50" onClose={setOpen}>
        <TransitionChild
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-500/75 transition-opacity" />
        </TransitionChild>

        <div className="fixed inset-0 z-10 w-screen overflow-y-auto">
          <div className="flex min-h-full items-stretch justify-center text-center md:items-center md:px-2 lg:px-4">
            <TransitionChild
              enter="ease-out duration-300"
              enterFrom="opacity-0 translate-y-4 md:translate-y-0 md:scale-95"
              enterTo="opacity-100 translate-y-0 md:scale-100"
              leave="ease-in duration-200"
              leaveFrom="opacity-100 translate-y-0 md:scale-100"
              leaveTo="opacity-0 translate-y-4 md:translate-y-0 md:scale-95"
            >
              <DialogPanel className="flex w-full transform text-left text-base transition md:my-8 md:max-w-2xl md:px-4 lg:max-w-4xl">
                <div className="relative flex w-full items-center overflow-hidden bg-white rounded-xl px-4 pb-8 pt-14 shadow-2xl sm:px-6 sm:pt-8 md:p-6 lg:p-8">
                  <button
                    type="button"
                    className="absolute right-4 top-4 text-gray-400 hover:text-gray-500 sm:right-6 sm:top-8 md:right-6 md:top-6 lg:right-8 lg:top-8"
                    onClick={() => setOpen(false)}
                  >
                    <span className="sr-only">Close</span>
                    <XMarkIcon className="h-6 w-6" aria-hidden="true" />
                  </button>

                  <div className="grid w-full grid-cols-1 items-start gap-x-6 gap-y-8 sm:grid-cols-12 lg:gap-x-8">
                    <div className="aspect-h-3 aspect-w-2 overflow-hidden rounded-lg bg-gray-100 sm:col-span-4 lg:col-span-5">
                      <img {...imgProps(product.images.imglink, '(min-width:640px) 300px, 90vw')} alt={product.images.imgalt} className="object-cover object-center" />
                    </div>
                    <div className="sm:col-span-8 lg:col-span-7">
                      <h2 className="text-2xl font-bold text-gray-900 sm:pr-12">{product.title}</h2>

                      <section aria-labelledby="information-heading" className="mt-2">
                        <h3 id="information-heading" className="sr-only">
                          Product information
                        </h3>

                        <p className="text-2xl text-gray-900">{money(product.discount)}</p>

                        {/* Reviews */}
                        <div className="mt-6">
                          <h4 className="sr-only">Reviews</h4>
                          <div className="flex items-center">
                            <Stars stars={product.stars}/>
                            <p className="sr-only">{product.stars} out of 5 stars</p>
                            <Link href={`/all-reviews/${product.productid}`} className="ml-3 text-sm font-medium text-primary-700 hover:text-primary-500">
                              {product.reviewCount} reviews
                            </Link>
                          </div>
                        </div>

                        {specs.length > 0 && (
                          <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1.5 border-t pt-4 text-sm sm:grid-cols-2">
                            {specs.map((s, i) => (
                              <div key={`${s.label}-${i}`} className="flex justify-between gap-3">
                                <dt className="text-gray-500">{s.label}</dt>
                                <dd className="max-w-[60%] break-words text-right text-gray-900">{s.value}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </section>

                      <section aria-labelledby="options-heading" className="mt-10">
                        <h3 id="options-heading" className="sr-only">
                          Product options
                        </h3>

                        <div>
                          {/* Colors */}
                        {product.colors.length != 0 && <fieldset aria-label="Choose a color">
                            <legend className="text-sm font-medium text-gray-900">Color</legend>

                            <RadioGroup
                              value={selectedColor}
                              onChange={setSelectedColor}
                              className="mt-4 flex items-center space-x-3"
                            >
                              {product.colors.map((color,index) => (
                                <Radio
                                  key={index}
                                  value={color}
                                  aria-label={color.name}
                                  className={({ focus, checked }) =>
                                    classNames(
                                      color.colorclass,
                                      focus && checked ? 'ring-3 ring-offset-1' : '',
                                      !focus && checked ? 'ring-2' : '',
                                      'relative -m-0.5 flex cursor-pointer items-center justify-center rounded-full p-0.5 focus:outline-hidden'
                                    )
                                  }
                                >
                                  <span
                                    aria-hidden="true"
                                    className={classNames(
                                      color.colorclass,
                                      'h-8 w-8 rounded-full border border-black border-opacity-10'
                                    )}
                                  />
                                </Radio>
                              ))}
                            </RadioGroup>
                          </fieldset>}

                          {/* Sizes */}
                          {product.sizes.length != 0 &&<fieldset className="mt-10" aria-label="Choose a size">
                            <div className="flex items-center justify-between">
                              <div className="text-sm font-medium text-gray-900">Size</div>
                            </div>

                            <RadioGroup
                              value={selectedSize}
                              onChange={setSelectedSize}
                              className="mt-4 grid grid-cols-4 gap-4"
                            >
                              {product.sizes.map((size,index) => (
                                <Radio
                                  key={index}
                                  value={size}
                                  disabled={!size.instock}
                                  className={({ focus }) =>
                                    classNames(
                                      size.instock
                                        ? 'cursor-pointer bg-white text-gray-900 shadow-xs'
                                        : 'cursor-not-allowed bg-gray-50 text-gray-200',
                                      focus ? 'ring-2 ring-primary-500' : '',
                                      'group relative flex items-center justify-center rounded-md border py-3 px-4 text-sm font-medium uppercase hover:bg-gray-50 focus:outline-hidden sm:flex-1'
                                    )
                                  }
                                >
                                  {({ checked, focus }) => (
                                    <>
                                      <span>{size.sizename}</span>
                                      {size.instock ? (
                                        <span
                                          className={classNames(
                                            checked ? 'border-primary-500' : 'border-transparent',
                                            focus ? 'border' : 'border-2',
                                            'pointer-events-none absolute -inset-px rounded-md'
                                          )}
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute -inset-px rounded-md border-2 border-gray-200"
                                        >
                                          <svg
                                            className="absolute inset-0 h-full w-full stroke-2 text-gray-200"
                                            viewBox="0 0 100 100"
                                            preserveAspectRatio="none"
                                            stroke="currentColor"
                                          >
                                            <line x1={0} y1={100} x2={100} y2={0} vectorEffect="non-scaling-stroke" />
                                          </svg>
                                        </span>
                                      )}
                                    </>
                                  )}
                                </Radio>
                              ))}
                            </RadioGroup>
                          </fieldset>
}
                          <button
                            onClick={addCart}
                            disabled={btnLoading || soldOut}
                            className="mt-6 flex w-full items-center justify-center rounded-md border border-transparent bg-primary-600 px-8 py-3 text-base font-medium text-white hover:bg-primary-700 focus:outline-hidden focus:ring-2 focus:ring-primary-600 focus:ring-offset-2"
                          >
                            {btnLoading ? <div className="relative"><div className=''>
                            <div className='shadow-sm rounded-xl w-[120px] mx-auto'>
                                <div className="border-gray-300 my-auto mx-auto h-8 w-8 animate-spin rounded-full border-8 border-t-primary-600" />
                            </div>
                            
                        </div></div> : soldOut ? "Sold out" : "Add to bag"}
                          </button>
                          {error ? <p role="alert" className="mt-2 text-sm text-red-600">{error}</p> : added ? <p role="status" className="mt-2 text-sm text-green-600">Added to bag.</p> : null}
                          <div className='w-full flex justify-center mt-2'>
                          <Link href={`/product/${product.productid}`} className="text-sm font-medium text-primary-700 hover:text-primary-500">
                              Go to Product Site
                          </Link>
                          </div>
                        </div>
                      </section>
                    </div>
                  </div>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  )
}