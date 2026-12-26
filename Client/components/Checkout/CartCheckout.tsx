import { money } from '@/components/Admin/format';
import { displayCtx, formatCtx, presentLines, presentPricing } from '@/Helpers/presentment';
import CurrencyNotice from './CurrencyNotice';
import { selectedCode } from '@/Helpers/currencyStore';
import Link from 'next/link';
import { countryNames } from '@/Helpers/countries';
import React,{useEffect,useLayoutEffect,useState,useRef} from 'react'
import userData from '@/controllers/userData';
import useAuth from '@/controllers/Authentication';
import { useApp } from '@/Helpers/AccountDialog';
import Loading from '../Loading';
import { usePathname, useRouter } from 'next/navigation';
import { paymentGatewayCartHandler, checkoutCartProductDataHandler, cartCashCheckoutHandler, quoteHandler} from '@/app/api/paymentSystem';
import { fetchShippingOptions } from '@/app/api/storefront';
import useCoupon from './useCoupon';
import { GiftCardField, GiftCardSummary } from './GiftCardField';
import { loadStripe } from "@stripe/stripe-js";
import { Elements } from "@stripe/react-stripe-js";
import { trackBeginCheckout, trackAddPaymentInfo, type CartLine } from '@/Helpers/analytics';
import CheckoutForm from "./CartCheckoutForm";
import AddressPicker, { type PickableAddress } from './AddressPicker';
import { userAddressAddHandler, userAddressUpdateHandler, userAddressDefaultHandler } from '@/app/api/userUpdate';
import { Description, Dialog, DialogPanel, DialogTitle } from '@headlessui/react'
interface ProductDetails {
  title: string;
  price: string;
  discount: string;
  sizename: string;
  colorname: string;
  imglink: string;
  imgalt: string;
  shippingcost: number;
  quantity:number;
}
interface Address {
    addressID:number;
    addressType:string;
    contactNumber:number;
    addressLine1:string
    addressLine2:string
    city:string;
    state:string;
    country:string;
    postalCode:string;
    userName:string;
    is_default:boolean;
}
interface Account{
    userID:number;
    userName:string;
    email:string;
    mobile_number:number|string;
    dob:string;
}
// Example object of ProductDetails with default values
// Created once: a new promise per render makes <Elements> warn about a changing `stripe` prop.
const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY as string);
const CartCheckout = () => {
    const {appState} = useApp();
    const loggedIn = appState.loggedIn;
    const pathname = usePathname();
    const [paymentCharge, setPaymentCharge] = useState(0);
    // Set when the card provider says it is unavailable, so the page can move the shopper to Payment on delivery.
    const [cardUnavailable, setCardUnavailable] = useState(false);
    const [loading, setloading] = useState(true);
    const [clientSecret, setClientSecret] = useState("");
    // Lets Stripe's form offer to save the card and re-offer saved ones (absent for guests or when unavailable).
    const [customerSessionClientSecret, setCustomerSessionClientSecret] = useState<string|undefined>(undefined);
    const dataChecked = useRef(false);
    const found = useRef(false);
    const [onlinePayment, setonlinePayment] = useState(true);
    const [allAddresses, setAllAddresses] = useState<PickableAddress[]>([]);
    const [shipCountry, setShipCountry] = useState('');
    const [shipOptions, setShipOptions] = useState<any[]>([]);
    const [shipFallback, setShipFallback] = useState<any>(null);
    const [serviceId, setServiceId] = useState<number|null>(null);
    const serviceIdRef = useRef<number|null>(null);
    const router = useRouter();
    const dataVar = useRef<ProductDetails[]>([]);
    const data = dataVar.current
    const genUserData = useRef<Account>({
        userID:0,
        userName:'',
        email:'',
        mobile_number:'',
        dob:''
    });
    const genUserAddress = useRef<Address>({
        addressID:0,
        addressType:'HOME',
        contactNumber:0,
        addressLine1:'',
        addressLine2:'',
        city:'',
        state:'',
        country:'',
        postalCode:'',
        userName:'',
        is_default:true
    });
    // The form the customer can actually edit. Seeded from the saved default address,
    // saved back before the order is placed, so the order ships to what they typed.
    const [addr, setAddr] = useState<Address>(genUserAddress.current);
    const [addrError, setAddrError] = useState<string|null>(null);
    const [savingAddr, setSavingAddr] = useState(false);
    const [editedAddr, setEditedAddr] = useState(false);
    const setField = (k: keyof Address, v: string) => {
        setEditedAddr(true);
        setAddrError(null);
        setAddr(prev => ({ ...prev, [k]: k === 'contactNumber' ? v : v } as Address));
    };
    /** Writes the typed address to the account. Returns false when the server rejected it. */
    async function saveAddress(): Promise<boolean> {
        if (!editedAddr) return true;
        const payload = {
            addressType: addr.addressType || 'HOME',
            contactNumber: String(addr.contactNumber ?? '').trim(),
            addressLine1: (addr.addressLine1 ?? '').trim(),
            addressLine2: (addr.addressLine2 ?? '').trim(),
            city: (addr.city ?? '').trim(),
            state: (addr.state ?? '').trim(),
            country: (addr.country ?? '').trim(),
            postalCode: String(addr.postalCode ?? '').trim(),
            userName: (addr.userName ?? '').trim(),
        };
        const missing = !payload.userName || !payload.contactNumber || !payload.addressLine1 || !payload.city || !payload.state || !payload.country || !payload.postalCode;
        if (missing) { setAddrError('Please fill in every delivery field, including state / province.'); return false; }
        setSavingAddr(true);
        const saved = addr.addressID
            ? await userAddressUpdateHandler(payload as unknown as Parameters<typeof userAddressUpdateHandler>[0], genUserData.current.userID, addr.addressID)
            : await userAddressAddHandler(payload as unknown as Parameters<typeof userAddressAddHandler>[0], genUserData.current.userID);
        setSavingAddr(false);
        if (saved.status !== 200) {
            setAddrError((saved as any).data?.error ?? (saved as any).data?.message ?? 'We could not save that address. Please check it and try again.');
            return false;
        }
        const addressID = (saved as any).addressID as number | undefined;
        const next: Address = { ...addr, ...payload, addressID: addressID ?? addr.addressID, contactNumber: payload.contactNumber as any };
        genUserAddress.current = next;
        setAddr(next);
        if (addressID) await userAddressDefaultHandler(addressID, genUserData.current.userID);
        setEditedAddr(false);
        return true;
    }
    const cp = useCoupon(
        (code, giftCode, method) => quoteHandler({userid: genUserData.current.userID, method, couponCode: code, giftCardCode: giftCode, shippingServiceId: serviceIdRef.current}),
        () => { paymentGateway(genUserData.current.userID); }
    );
    const shipping = cp.pricing ? cp.pricing.shipping : data.reduce((sum, item) => (sum + (item.shippingcost*item.quantity)), 0);
    const taxes = data.reduce((sum, item) => sum + (parseFloat(item.price) * (18 / 100))*item.quantity, 0);
    const subTotal = data.reduce((sum, item) => sum + parseFloat(item.price)*item.quantity, 0);
    const subTotalWithoutTax = data.reduce((sum, item) => sum + (parseFloat(item.price)-(parseFloat(item.price)*18/100))*item.quantity, 0);
    const discount = data.reduce((sum, item) => sum + (parseFloat(item.price) - parseFloat(item.discount))*item.quantity, 0);
    const totalAmount = cp.pricing ? cp.pricing.total : subTotal + paymentCharge - discount + shipping;

    const formattedSubTotal = (cp.pricing ? cp.pricing.subtotal : data.reduce((sum, item) => sum + parseFloat(item.discount)*item.quantity, 0)).toFixed(2);
    const formattedShipping = shipping.toFixed(2);
    const formattedTaxes = taxes.toFixed(2);
    const formattedDiscount = discount.toFixed(2);
    const [dialogType, setdialogType] = useState<null|string>(null);
    const formattedTotalAmount = totalAmount.toFixed(2);
    const ctx = displayCtx();
    const view = cp.pricing ? presentPricing(cp.pricing, ctx) : null;
    const show = (n: number) => formatCtx(n, ctx);
    // Line totals that add up to the subtotal shown (unit price x quantity, shared out in whole cents).
    const lineTotals = view ? presentLines(data.map(i => parseFloat(i.discount) * i.quantity), view.subtotal, ctx) : null;
    const orderID = useRef(0);
    const {checkSession} = useAuth();
    const { grabUserData } = userData();
    const orderCreationError = useRef(false);
    const [loadError, setLoadError] = useState<string|null>(null);
    const [orderError, setOrderError] = useState<string|null>(null);
    // Why the card form could not start. Only relevant while card is the chosen way to pay.
    const [cardError, setCardError] = useState<string|null>(null);
    async function dataRequest(userID:number){
        const response = await checkoutCartProductDataHandler(userID);
        switch (response.status) {
          case 200:
          dataVar.current = response.data.products;
          found.current = true;
          break;
          case 404:
            setLoadError('Your cart is empty, or the items in it are no longer available.');
            setloading(false);
            break;
        default:
            setLoadError('We could not load your checkout. Please try again in a moment.');
            setloading(false);
            break;
          }
    }
    async function sync(){
      const sessionCheck = await checkSession();
      const userDataCheck = await grabUserData();
      if(!sessionCheck?.success || !sessionCheck?.data?.userID) { router.push('/sign-in?next=/cart-checkout'); return; }
      await dataRequest(sessionCheck.data.userID);
      if(!found.current) return;
      dataChecked.current = true;
      if(userDataCheck?.success) {
        if(userDataCheck.addresses?.length === 0) {setdialogType('addressRequired');setloading(false);return};
        setAllAddresses((userDataCheck.addresses ?? []) as PickableAddress[]);
        if(sessionCheck.data != undefined) genUserData.current = sessionCheck.data;
        if(userDataCheck.addresses != undefined && userDataCheck.addresses.length > 0) userDataCheck.addresses.map((each: Address)=>{if(each.is_default) genUserAddress.current=each});
        if(genUserAddress.current.addressID === 0){ setdialogType('defaultAddressRequired');setloading(false);return}
        setAddr(genUserAddress.current);
        setShipCountry(genUserAddress.current.country);
        paymentGateway(genUserData.current.userID);
        cp.refresh('card');
        loading && setloading(false);
      }else{
        router.push('/sign-in?next=/cart-checkout');
      }
    }
    // Delivery services for the destination. A country with no services falls back to the single configured rate.
    useEffect(() => {
      if (!shipCountry) return;
      let live = true;
      const subtotal = data.reduce((n, item) => n + parseFloat(item.discount) * item.quantity, 0);
      fetchShippingOptions(shipCountry, subtotal).then(r => {
        if (!live || r.status !== 200) return;
        const list = r.data.services ?? [];
        setShipOptions(list);
        setShipFallback(list.length ? null : (r.data.fallback ?? null));
        if (list.length && serviceIdRef.current === null) {
          serviceIdRef.current = list[0].serviceid;
          setServiceId(list[0].serviceid);
          paymentGateway(genUserData.current.userID);
          cp.refresh('card');
        }
      });
      return () => { live = false; };
    }, [shipCountry]);
    /** Saves the edited address and re-prices, because the payment intent is built from the saved address. */
    async function commitAddress() {
        if (!editedAddr) return;
        const ok = await saveAddress();
        if (ok) { await paymentGateway(genUserData.current.userID); cp.refresh('card'); }
    }
    async function paymentGateway(userID:number){
        !loading && setloading(true);
        // A gift card that covers the whole order needs no card payment, so there is nothing to start.
        const ClientS: {status?:number,clientSecret:string,customerSessionClientSecret?:string,error?:string} = cp.coveredRef.current ? {clientSecret:''} : await paymentGatewayCartHandler(userID,cp.couponRef.current,cp.giftRef.current,selectedCode(),serviceIdRef.current);
        // Say why card payment is unavailable (out of stock, bad coupon...) instead of showing an empty payment area.
        setCardError(ClientS.error ?? null);
        if (ClientS.status === 503) {
            // Card payments are down (not the shopper's fault): carry on with Payment on delivery rather than a stuck page.
            setCardUnavailable(true);
            setonlinePayment(false);
            setPaymentCharge(15);
            cp.refresh('cod');
        }
        setClientSecret(ClientS.clientSecret);
        setCustomerSessionClientSecret(ClientS.customerSessionClientSecret);
        setloading(false);
    }
    // The pixel calls want the basket as products, not the cart rows this page renders.
    const analyticsLines = (): CartLine[] => data.map((item, i) => ({
        productid: (item as any).productid ?? i, title: item.title,
        price: parseFloat(item.discount) || 0, quantity: item.quantity,
        colorid: (item as any).colorid ?? null, sizeid: (item as any).sizeid ?? null,
    }));
    const basketValue = () => data.reduce((n, item) => n + (parseFloat(item.discount) || 0) * item.quantity, 0);
    // Once per visit to this page, say the basket reached checkout. Keyed on the cart's
    // contents so a re-render (shipping rate refresh, coupon) doesn't report it again.
    const beginTracked = useRef(false);
    useEffect(() => {
        if (beginTracked.current || !dataChecked.current || data.length === 0) return;
        beginTracked.current = true;
        trackBeginCheckout(analyticsLines(), basketValue(), undefined, cp.couponRef.current ?? undefined);
    }, [data.length]);
    async function createOrder(e:any){
        e.preventDefault();
        setOrderError(null);
        setloading(true);
        // The order is built from the account's default address, so a typed change must land first.
        if (!(await saveAddress())) { setloading(false); return; }
        const createOrder = await cartCashCheckoutHandler(genUserData.current.userID,cp.couponRef.current,cp.giftRef.current,cp.coveredRef.current,selectedCode(),serviceIdRef.current)
        switch (createOrder.status) {
            case 200:
                setloading(false);
                orderID.current=createOrder.data.orderid;
                router.push(`/cart-confirmation/${createOrder.status}?order=${createOrder.data.orderid}`)
                break;
            default:
                orderCreationError.current=true;
                setOrderError(createOrder.data?.error ?? 'We could not place your order. Please try again.');
                setloading(false);
                break;
        }
    }
    useLayoutEffect(() => {
      sync();
    }, []);
    
    const appearance:{theme:"stripe"|"night"} = {
        theme: "stripe",
    };
    const options = {
        clientSecret,
        ...(customerSessionClientSecret ? { customerSessionClientSecret } : {}),
        appearance
    };
  if (loadError) return (
    <section className="flex h-screen w-full items-center justify-center bg-white p-6">
      <div role="alert" className="max-w-md rounded-xl border p-8 text-center">
        <h1 className="text-lg font-semibold text-gray-900">Can&rsquo;t continue to checkout</h1>
        <p className="mt-2 text-sm text-gray-600">{loadError}</p>
        <Link href="/" className="mt-4 inline-block rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-medium text-white">Continue shopping</Link>
      </div>
    </section>
  );
  return (
    <section className="bg-white py-8 h-screen w-full overflow-x-hidden antialiased relative md:py-6">
        <Dialog open={dialogType==='addressRequired'} onClose={() => setdialogType('addressRequired')} className="relative z-50">
                <div className="fixed inset-0 flex w-screen items-center justify-center p-4">
                <DialogPanel className="max-w-lg space-y-4 border bg-white p-12 rounded-xl text-center shadow-sm">
                    <DialogTitle className="font-bold">Address Required</DialogTitle>
                    <Description>Please add a delivery address to continue with your order.</Description>
                    <div className="flex justify-center gap-4">
                        <button className='btn-outline' onClick={() => {router.push('/account-settings?next='+encodeURIComponent(window.location.pathname))}}>Go to Account Settings</button>
                    </div>
                </DialogPanel>
                </div>
        </Dialog>
        <Dialog open={dialogType==='defaultAddressRequired'} onClose={() => setdialogType('defaultAddressRequired')} className="relative z-50">
                <div className="fixed inset-0 flex w-screen items-center justify-center p-4">
                <DialogPanel className="max-w-lg space-y-4 border bg-white p-12 rounded-xl text-center shadow-sm">
                    <DialogTitle className="font-bold">Default Address Required</DialogTitle>
                    <Description>Please choose which of your saved addresses is the default, or add a new one, to continue with your order.</Description>
                    <div className="flex justify-center gap-4">
                        <button className='btn-outline' onClick={() => {router.push('/account-settings?next='+encodeURIComponent(window.location.pathname))}}>Go to Account Settings</button>
                    </div>
                </DialogPanel>
                </div>
        </Dialog>
    {loading && <div className='w-full h-screen absolute'>{loading && <div className='absolute left-0 right-0 top-[30%] z-50'><Loading/></div>}</div> }
    <div className="mx-auto max-w-(--breakpoint-xl) px-4 2xl:px-0">
        <ol className="items-center flex w-full max-w-2xl text-center text-sm font-medium text-gray-500 sm:text-base">
        <li className="after:border flex items-center text-primary-700 after:mx-6 after:hidden after:h-1 after:w-full after:border-b after:border-gray-200 sm:after:inline-block sm:after:content-[''] md:w-full xl:after:mx-10">
            <span className="flex items-center after:mx-2 after:text-gray-200 after:content-['/'] sm:after:hidden">
            <svg className="me-2 h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">
                <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.5 11.5 11 14l4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            Cart
            </span>
        </li>

        <li className="after:border flex items-center text-primary-700 after:mx-6 after:hidden after:h-1 after:w-full after:border-b after:border-gray-200 sm:after:inline-block sm:after:content-[''] md:w-full xl:after:mx-10">
            <span className="flex items-center after:mx-2 after:text-gray-200 after:content-['/'] sm:after:hidden">
            <svg className="me-2 h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">
                <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.5 11.5 11 14l4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            Checkout
            </span>
        </li>

        <li className="flex shrink-0 items-center">
            <svg className="me-2 h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" viewBox="0 0 24 24">
            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.5 11.5 11 14l4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            Order summary
        </li>
        </ol>

        <div className="mt-6 sm:mt-8 lg:flex lg:items-start lg:gap-12 xl:gap-16">
        <form action="/" id='informational-form' onSubmit={createOrder} className="min-w-0 flex-1 space-y-8">
            {allAddresses.length > 0 && <AddressPicker addresses={allAddresses} userID={genUserData.current.userID} returnTo={pathname ?? '/'} onChanged={async () => { setloading(true); await sync(); }}/>}
            <div className="space-y-4">
            <h2 className="text-xl font-semibold text-gray-900">Delivery Details</h2>
            <p className="text-sm text-gray-600">Check where this order should go. Anything you change here is saved to your account when you place the order.</p>
            {addrError && <p role="alert" className="text-sm text-red-600">{addrError}</p>}
            
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                <label htmlFor="your_name" className="mb-2 block text-sm font-medium text-gray-900"> Your name* </label>
                <input value={addr.userName} onChange={e => setField('userName', e.target.value)} type="text" id="your_name" autoComplete="name" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="Full name" required />
                </div>

                <div>
                <label htmlFor="your_email" className="mb-2 block text-sm font-medium text-gray-900"> Your email* </label>
                <input disabled={true} value={genUserData.current.email} type="email" id="your_email" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="you@example.com" required />
                <p className="mt-1 text-xs text-gray-500">Receipts and updates go to your account email. Change it in Account settings.</p>
                </div>

                <div>
                <div className="mb-2 flex items-center gap-2">
                    <label htmlFor="select-country-input-3" className="block text-sm font-medium text-gray-900"> Country* </label>
                </div>
                <input value={addr.country} onChange={e => { setField('country', e.target.value); setShipCountry(e.target.value); }} type='text' placeholder='Country' id="select-country-input-3" list="country-options" autoComplete="country-name" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" required/>
                <datalist id="country-options">{countryNames().map(n => <option key={n} value={n} />)}</datalist>
                </div>

                <div>
                <div className="mb-2 flex items-center gap-2">
                    <label htmlFor="select-city-input-3" className="block text-sm font-medium text-gray-900"> City* </label>
                </div>
                <input value={addr.city} onChange={e => setField('city', e.target.value)} type='text' placeholder='City' id="select-city-input-3" autoComplete="address-level2" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" required/>
                </div>

                <div>
                <label htmlFor="state-input" className="mb-2 block text-sm font-medium text-gray-900"> State / province* </label>
                <input value={addr.state} onChange={e => setField('state', e.target.value)} type="text" id="state-input" autoComplete="address-level1" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="State / province" required />
                </div>

                <div>
                <label htmlFor="phone-input-3" className="mb-2 block text-sm font-medium text-gray-900"> Phone Number* </label>
                <input value={String(addr.contactNumber ?? '')} onChange={e => setField('contactNumber', e.target.value)} type="tel" id="phone-input-3" autoComplete="tel" inputMode="tel" pattern="\+?[0-9 ()\-]{6,20}" title="Enter a phone number using digits, spaces and + ( ) - only" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="Phone number" required />
                </div>

                <div>
                <label htmlFor="pincode" className="mb-2 block text-sm font-medium text-gray-900"> Postal code* </label>
                <input value={String(addr.postalCode ?? '')} onChange={e => setField('postalCode', e.target.value)} type="text" id="pincode" autoComplete="postal-code" pattern="[A-Za-z0-9 \-]{3,10}" title="Enter a valid postal code (letters, digits, spaces and dashes)" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="Postal code" required />
                </div>

                <div>
                <label htmlFor="address1" className="mb-2 block text-sm font-medium text-gray-900">Address 1*</label>
                <input value={addr.addressLine1} onChange={e => setField('addressLine1', e.target.value)} type="text" id="address1" autoComplete="address-line1" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="Address Line 1" required />
                </div>

                <div>
                <label htmlFor="address2" className="mb-2 block text-sm font-medium text-gray-900">Address 2</label>
                <input value={addr.addressLine2} onChange={e => setField('addressLine2', e.target.value)} type="text" id="address2" autoComplete="address-line2" className="block w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:bg-gray-50" placeholder="Apartment, suite, etc. (optional)" />
                </div>
            </div>
            {editedAddr && <button type="button" onClick={commitAddress} disabled={savingAddr} className="btn-outline disabled:opacity-60">{savingAddr ? 'Saving…' : 'Save address & update delivery'}</button>}
            </div>

            <div className="space-y-4">
            <h3 className="text-xl font-semibold text-gray-900">Payment</h3>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 ps-4">
                <div className="flex items-start">
                    <div className="flex h-5 items-center">
                    <input checked={onlinePayment} onChange={()=>{setonlinePayment(true);setPaymentCharge(0);setCardUnavailable(false);cp.refresh('card')}} id="online-payment" aria-describedby="online-payment-text" type="radio" name="payment-method" value="" className="h-4 w-4 border-gray-300 bg-white text-primary-700 focus:ring-2 focus:ring-primary-600" />
                    </div>

                    <div className="ms-4 text-sm">
                    <label htmlFor="online-payment" className="font-medium leading-none text-gray-900"> Online Payment </label>
                    <p id="online-payment-text" className="mt-1 text-xs font-normal text-gray-500">Pay with your Bank/Card</p>
                    </div>
                </div>
                </div>

                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 ps-4">
                <div className="flex items-start">
                    <div className="flex h-5 items-center">
                    <input checked={!onlinePayment} onChange={()=>{setonlinePayment(false);setPaymentCharge(15);cp.refresh('cod')}} id="pay-on-delivery" aria-describedby="pay-on-delivery-text" type="radio" name="payment-method" value="" className="h-4 w-4 border-gray-300 bg-white text-primary-700 focus:ring-2 focus:ring-primary-600" />
                    </div>

                    <div className="ms-4 text-sm">
                    <label htmlFor="pay-on-delivery" className="font-medium leading-none text-gray-900"> Payment on delivery </label>
                    <p id="pay-on-delivery-text" className="mt-1 text-xs font-normal text-gray-500">A payment processing fee is added (see the order summary)</p>
                    </div>
                </div>
                </div>

            </div>
            </div>

            {shipOptions.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-xl font-semibold text-gray-900">Delivery method</h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {shipOptions.map((o: any) => (
                  <div key={o.serviceid} className={`rounded-lg border p-4 ps-4 ${serviceId === o.serviceid ? 'border-primary-600 bg-primary-50' : 'border-gray-200 bg-gray-50'}`}>
                    <div className="flex items-start">
                      <input type="radio" id={`ship-${o.serviceid}`} name="delivery-method" className="mt-1 h-4 w-4 border-gray-300 text-primary-700 focus:ring-2 focus:ring-primary-600" checked={serviceId === o.serviceid} onChange={() => { serviceIdRef.current = o.serviceid; setServiceId(o.serviceid); if (onlinePayment) { paymentGateway(genUserData.current.userID); cp.refresh('card'); } else cp.refresh('cod'); }} />
                      <label htmlFor={`ship-${o.serviceid}`} className="ms-4 text-sm">
                        <span className="font-medium leading-none text-gray-900">{o.price === 0 ? 'Free' : money(o.price)} · {o.name}</span>
                        <p className="mt-1 text-xs text-gray-500">Arrives in {o.minDays}–{o.maxDays} days</p>
                        {o.freeOver !== null && <p className="text-xs text-gray-500">Free over {money(o.freeOver)}</p>}
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            )}
            {shipOptions.length === 0 && shipFallback && (
              <p className="text-sm text-gray-600">Delivery: <span className="font-medium">{shipFallback.name}</span>{shipFallback.price === 0 ? ' (free)' : ` · ${money(shipFallback.price)}`}</p>
            )}

            {/* <div className="space-y-4">
            <h3 className="text-xl font-semibold text-gray-900">Delivery Methods</h3> */}

            {/* <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 ps-4">
                <div className="flex items-start">
                    <div className="flex h-5 items-center">
                    <input id="dhl" aria-describedby="dhl-text" type="radio" name="delivery-method" value="" className="h-4 w-4 border-gray-300 bg-white text-primary-700 focus:ring-2 focus:ring-primary-600" />
                    </div>

                    <div className="ms-4 text-sm">
                    <label htmlFor="dhl" className="font-medium leading-none text-gray-900"> $15 - DHL Fast Delivery </label>
                    <p id="dhl-text" className="mt-1 text-xs font-normal text-gray-500">Get it by Tommorow</p>
                    </div>
                </div>
                </div>

                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 ps-4">
                <div className="flex items-start">
                    <div className="flex h-5 items-center">
                    <input id="fedex" aria-describedby="fedex-text" type="radio" name="delivery-method" value="" className="h-4 w-4 border-gray-300 bg-white text-primary-700 focus:ring-2 focus:ring-primary-600" defaultChecked />
                    </div>

                    <div className="ms-4 text-sm">
                    <label htmlFor="fedex" className="font-medium leading-none text-gray-900"> Free Delivery - FedEx </label>
                    <p id="fedex-text" className="mt-1 text-xs font-normal text-gray-500">Get it by {getDateXDaysFromNow(4)}</p>
                    </div>
                </div>
                </div>

                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 ps-4">
                <div className="flex items-start">
                    <div className="flex h-5 items-center">
                    <input id="express" aria-describedby="express-text" type="radio" name="delivery-method" value="" className="h-4 w-4 border-gray-300 bg-white text-primary-700 focus:ring-2 focus:ring-primary-600" />
                    </div>

                    <div className="ms-4 text-sm">
                    <label htmlFor="express" className="font-medium leading-none text-gray-900"> $49 - Express Delivery </label>
                    <p id="express-text" className="mt-1 text-xs font-normal text-gray-500">Get it today</p>
                    </div>
                </div>
                </div>
            </div>
            </div> */}
            {dataVar.current.map((each,index)=><div key={index} className="p-4 mb-8 flex flex-col gap-4">
                <div className="flex border min-h-[150px] rounded-xl px-6 py-6 items-center mb-4">
                    <img src={each.imglink} alt={each.imgalt} width={100} height={100} className="mr-10 bg-gray-50 rounded-xl"/>
                    <div className='flex flex-col gap-5 sm:gap-0 sm:flex-row justify-between w-full items-center'>
                    <div className={`flex flex-col ${(each.sizename != null || each.colorname != null) ? 'gap-1' : 'gap-5'}`}>
                        <h4 className="font-medium text-xl">{each.title}</h4>
                        {each.sizename != null && <p className='text-sm font-medium'>Size: <span className='font-semibold'>{each.sizename}</span></p>}
                        {each.colorname != null && <p className='text-sm font-medium'>Color: <span className='font-semibold'>{each.colorname}</span></p>}
                        <p className='text-sm text-silver'>Quantity: <span className='text-black font-semibold'>{each.quantity}</span></p>
                    </div>
                    <div>
                        {/* The line's total (price x quantity); in another currency these add up exactly to the subtotal below. */}
                        <p className='font-medium text-3xl'>{lineTotals ? show(lineTotals[index]) : money(parseFloat(each.discount) * each.quantity)}</p>
                        <p className='font-medium text-xl line-through'>{money(parseFloat(each.price) * each.quantity)}</p>
                    </div>
                    </div>
                </div>
            </div>)}
            <div>
            <label htmlFor="voucher" className="mb-2 block text-sm font-medium text-gray-900"> Have a promotional code? </label>
            <div className="flex max-w-md items-center gap-4">
                <input type="text" id="voucher" value={cp.input} disabled={!!cp.coupon} onChange={(e)=>cp.setInput(e.target.value)} onKeyDown={(e)=>{if(e.key==='Enter'){e.preventDefault();cp.apply(onlinePayment?'card':'cod')}}} className="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm uppercase text-gray-900 focus:border-primary-600 focus:ring-primary-600 disabled:opacity-60" placeholder="Enter code" />
                {cp.coupon
                  ? <button type="button" aria-label="Remove promo code" onClick={()=>cp.remove(onlinePayment?'card':'cod')} className="flex items-center justify-center rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100">Remove</button>
                  : <button type="button" aria-label="Apply promo code" disabled={cp.busy || !cp.input.trim()} onClick={()=>cp.apply(onlinePayment?'card':'cod')} className="flex items-center justify-center rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-800 focus:outline-hidden focus:ring-4 focus:ring-primary-300 disabled:opacity-50">Apply</button>}
            </div>
            {cp.message && <p role={cp.message.kind==='error'?'alert':'status'} className={`mt-2 text-sm ${cp.message.kind==='error'?'text-red-600':'text-green-600'}`}>{cp.message.text}</p>}
            <GiftCardField cp={cp} method={onlinePayment?'card':'cod'} />
            </div>
        </form>
        

        <div className="mt-6 w-full space-y-6 sm:mt-8 lg:mt-0 lg:max-w-xs xl:max-w-md">
            <div className="flow-root">
                <div className="-my-3 divide-y divide-gray-200">
                    <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Subtotal</dt>
                    <dd className="text-base font-medium text-gray-900">{view ? show(view.subtotal) : money(formattedSubTotal)}</dd>
                    </dl>

                    <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Shipping Charge</dt>
                    <dd className="text-base font-medium text-gray-900">{view ? show(view.shipping) : money(formattedShipping)}</dd>
                    </dl>

                    {paymentCharge != 0 && <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Payment Processing Charge</dt>
                    <dd className="text-base font-medium text-gray-900">{view ? show(view.codFee) : money(paymentCharge)}</dd>
                    </dl>}

                    {cp.coupon && cp.pricing && <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Coupon ({cp.coupon})</dt>
                    <dd className="text-base font-medium text-green-500">-{view ? show(view.discount) : money(cp.pricing.discount)}</dd>
                    </dl>}

                    {cp.pricing && cp.pricing.tax > 0 && <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Sales tax</dt>
                    <dd className="text-base font-medium text-gray-900">{view ? show(view.tax) : money(cp.pricing.tax.toFixed(2))}</dd>
                    </dl>}

                    {cp.pricing && cp.pricing.pointsDiscount > 0 && <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Loyalty points</dt>
                    <dd className="text-base font-medium text-green-500">-{money(cp.pricing.pointsDiscount)}</dd>
                    </dl>}

                    {cp.pricing && cp.pricing.storeCredit > 0 && <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-normal text-gray-500">Store credit</dt>
                    <dd className="text-base font-medium text-green-500">-{money(cp.pricing.storeCredit)}</dd>
                    </dl>}

                    <dl className="flex items-center justify-between gap-4 py-3">
                    <dt className="text-base font-bold text-gray-900">Total</dt>
                    <dd className="text-base font-bold text-gray-900">{view ? show(view.total) : money(formattedTotalAmount)}</dd>
                    </dl>
                    {cp.pricing && cp.pricing.total - cp.pricing.due - cp.pricing.giftCard - (cp.pricing.storeCredit ?? 0) > 0.004 && (
                      <dl className="flex items-center justify-between gap-4 py-3">
                        <dt className="text-base font-normal text-gray-500">Pre-order balance due later</dt>
                        <dd className="text-base font-medium text-gray-900">{money(cp.pricing.total - cp.pricing.due - cp.pricing.giftCard - (cp.pricing.storeCredit ?? 0))}</dd>
                      </dl>
                    )}
                    <GiftCardSummary cp={cp} />
                </div>
            </div>
            
            <div className="space-y-3">
            <CurrencyNotice online={onlinePayment && !cp.covered} />
            {cardUnavailable && !onlinePayment && <p role='status' className='text-sm text-amber-700'>Card payment is unavailable right now, so we switched you to Payment on delivery. <button type='button' onClick={()=>{setCardUnavailable(false);setonlinePayment(true);setPaymentCharge(0);cp.refresh('card');paymentGateway(genUserData.current.userID)}} className='underline'>Try card again</button></p>}
            {(orderError || (onlinePayment && !cp.covered ? cardError : null)) && <p role='alert' className='text-sm font-medium text-red-600'>{orderError || cardError}{!orderError && <button type='button' onClick={()=>paymentGateway(genUserData.current.userID)} className='ml-2 underline'>Try again</button>}</p>}
            {(!onlinePayment || cp.covered) && <button form='informational-form' disabled={!loggedIn || loading} type="submit" className="flex w-full items-center justify-center rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-800 focus:outline-hidden focus:ring-4  focus:ring-primary-300 disabled:opacity-50">{loading ? 'Placing order…' : 'Place Order'}</button>}
            </div>
            <div id='payment-integration' className={`payment-integration`}>
                {(clientSecret && onlinePayment && !cp.covered) && (
                    <Elements key={clientSecret} options={options} stripe={stripePromise}>
                    <CheckoutForm orderID={orderID.current} userID={genUserData.current.userID} beforePay={saveAddress} onPaymentInfo={() => trackAddPaymentInfo(analyticsLines(), basketValue(), undefined, cp.couponRef.current ?? undefined)}/>
                    </Elements>
                )}
            </div>
        </div>
        </div>
    </div>
        
    </section>
  )
}

export default CartCheckout
