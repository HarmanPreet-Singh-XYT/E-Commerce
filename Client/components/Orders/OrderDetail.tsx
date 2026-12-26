import { moneyAt } from '@/components/Admin/format';
import { formatCtx, orderCtx, presentLines, presentPricing } from '@/Helpers/presentment';
import formatDate from '@/app/api/dateConvert';
import { orderDetailHandler } from '@/app/api/orders';
import React, { useLayoutEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import Loading from '../Loading';
import Link from 'next/link';
import OrderNotFound from './OrderNotFound';
import NotLoggedin from './NotLoggedin';
import OrderActions from './OrderActions';
// Interface for address
interface Address {
  username: string;
  contactnumber: string;
  addressline1: string;
  addressline2: string;
  city: string;
  state: string;
  country: string;
  postalcode: string;
}

// Main interface for the order
interface Order {
  currency?: string | null;
  fx_rate?: string | number | null;
  charge_minor?: string | number | null;
  orderid: number;
  createdat: string;
  deliveredat: string;
  orderstatus: string;
  paymentstatus: string;
  paymentmethod: string;
  username: string;
  email: string;
  mobile_number: string;
  title: string;
  discount: string;
  price:string;
  shippingcost: string;
  quantity: number;
  imglink: string;
  imgalt: string;
  billingaddress: Address;
  addressid: number;
  colorid: number | null;
  sizeid: number | null;
  productid: number;
  order_code: string;
  totalamount: string;
  shippingaddress: Address;
  colorname: string | null;
  sizename: string | null;
  subtotal?: string | null;
  discount_amount?: string | null;
  tax_amount?: string | null;
  coupon_code?: string | null;
  gift_card_amount?: string | null;
  credit_amount?: string | null;
  points_discount?: string | null;
  items?: { productid: number; title: string; quantity: number; unit_price: string }[];
}
const emptyOrder: Order = {
  orderid: 0,
  createdat: "",
  deliveredat: "",
  orderstatus: "",
  paymentstatus: "",
  paymentmethod: "",
  username: "",
  email: "",
  mobile_number: "",
  title: "",
  discount: "0.00",
  price:"0.00",
  shippingcost: "0.00",
  quantity: 0,
  imglink: "",
  imgalt: "",
  billingaddress: {
      username: "",
      contactnumber: "",
      addressline1: "",
      addressline2: "",
      city: "",
      state: "",
      country: "",
      postalcode: ""
  },
  addressid: 0,
  colorid: null,
  sizeid: null,
  productid: 0,
  order_code: "",
  totalamount: "0.00",
  shippingaddress: {
      username: "",
      contactnumber: "",
      addressline1: "",
      addressline2: "",
      city: "",
      state: "",
      country: "",
      postalcode: ""
  },
  colorname: null,
  sizename: null
};

const OrderDetail = () => {
    const dataVar = useRef<Order>(emptyOrder);
    const data = dataVar.current
    // Every amount on this page is shown in the currency (and at the rate) the order was placed with.
    const money = (n: number | string) => moneyAt(n, data.currency, data.fx_rate);
    const [loading, setloading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const found = useRef<boolean>(false)
    const dataChecked = useRef(false);
    const loggedIn = useRef(true);
    const paymentCharge = useRef(0);
    const shipping = parseFloat(data.shippingcost);
    const taxes = parseFloat(data.price) * 0.18 * data.quantity;
    const subTotal = parseFloat(data.price) * data.quantity;
    const subTotalWithoutTax = (parseFloat(data.price) * 0.82) * data.quantity; // 100% - 18% tax
    const discount = (parseFloat(data.price) - parseFloat(data.discount)) * data.quantity;
    const totalAmount = subTotalWithoutTax - discount + shipping + taxes + paymentCharge.current; // Assuming paymentCharge is 0 for simplicity
    // Orders placed since pricing was stored on the order show exactly what was charged.
    const stored = data.subtotal != null;
    const storedTax = parseFloat(data.tax_amount ?? '0');
    const storedDiscount = parseFloat(data.discount_amount ?? '0');
    const storedCodFee = stored ? Math.max(0, parseFloat(data.totalamount) - (parseFloat(data.subtotal as string) - storedDiscount + shipping + storedTax)) : 0;
    const formattedSubTotal = stored ? parseFloat(data.subtotal as string).toFixed(2) : subTotalWithoutTax.toFixed(2);
    const formattedShipping = shipping.toFixed(2);
    const formattedTaxes = taxes.toFixed(2);
    const formattedDiscount = stored ? storedDiscount.toFixed(2) : discount.toFixed(2);
    const formattedTotalAmount = stored ? parseFloat(data.totalamount).toFixed(2) : totalAmount.toFixed(2);
    // Shown in the currency the order was paid in, with the rows adding up exactly to what was charged.
    const orderCurrency = stored ? orderCtx(data.currency, data.fx_rate, data.charge_minor) : null;
    const giftPaid = parseFloat(data.gift_card_amount ?? '0');
    const creditPaid = parseFloat(data.credit_amount ?? '0');
    const pointsPaid = parseFloat(data.points_discount ?? '0');
    const view = stored ? presentPricing({ subtotal: parseFloat(formattedSubTotal), shipping, codFee: storedCodFee, tax: storedTax, discount: storedDiscount, giftCard: giftPaid, storeCredit: creditPaid, pointsDiscount: pointsPaid, total: parseFloat(formattedTotalAmount), due: parseFloat(formattedTotalAmount) - giftPaid - creditPaid }, orderCurrency) : null;
    const shown = (n: number) => formatCtx(n, orderCurrency);
    const itemTotals = view && data.items ? presentLines(data.items.map(it => parseFloat(it.unit_price) * it.quantity), view.subtotal, orderCurrency) : null;
    const params = useParams<{ orderid: string }>()
    async function fetchData(){
      setLoadFailed(false);
      setloading(true);
      const response = await orderDetailHandler(params.orderid);
      switch (response.status) {
        case 200:
          if(response.data.data != undefined) {
            dataVar.current = response.data.data
            found.current = true;
            dataChecked.current = true;
            if(response.data.data.paymentmethod==='Payment on Delivery') paymentCharge.current=15;
            setloading(false);
          } else {
            dataChecked.current = true;
            setLoadFailed(true);
            setloading(false);
          }
          break;
        case 401:
        case 210:
        case 250:
          loggedIn.current = false;
          setloading(false);
          break;
        case 404:
          dataChecked.current = true;
          setloading(false);
          break;
        default:
          dataChecked.current = true;
          setLoadFailed(true);
          setloading(false);
          break;
      }
    }
    useLayoutEffect(() => {
      dataChecked.current = false;
      found.current = false;
      loggedIn.current = true;
      fetchData();
    }, [params.orderid])
    return (
      <div>
      {loading && <div className='w-full h-[500px]'>{loading && <div className='absolute left-0 right-0 top-[30%] z-50'><Loading/></div>}</div> }
      {(!loggedIn.current) && <NotLoggedin/>}
      {(!loading && loadFailed && loggedIn.current) && <div role="alert" className="mx-auto mt-16 max-w-md text-center">
        <p className="font-medium text-gray-900">We could not load this order right now.</p>
        <button type="button" onClick={fetchData} className="mt-3 rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-800">Try again</button>
      </div>}
      {(dataChecked.current && !found.current && !loadFailed && loggedIn.current) && <OrderNotFound/>}
      {(dataChecked.current && found.current && loggedIn.current && !loadFailed) && <div className="2xl:w-4/6 mx-auto p-4 bg-white rounded-lg mt-10 mb-10">
        <h2 className="text-4xl font-medium mb-12">Your Order Details</h2>
        <div className="text-lg font-medium mb-4">Order <span className='font-semibold'>#{data.orderid}</span></div>
        <div className="text-gray-700 mb-8 text-lg">Thank you for shopping with us!</div>
        
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-8">
          <div className="border p-8 rounded-xl gap-6 flex flex-col">
            <h3 className="font-semibold text-xl mb-2">Order Info</h3>
            <div className='grid grid-cols-2'>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Order Date</p>
                <p className='font-medium'>{formatDate(data.createdat)}</p>
              </div>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Delivery Date</p>
                <p className='font-medium'>{formatDate(data.deliveredat)}</p>
              </div>
            </div>
            <div className='grid grid-cols-2'>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Status</p>
                <p className='font-medium'>{data.orderstatus}</p>
              </div>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Payment Status</p>
                <p className='font-medium'>{data.paymentstatus}</p>
              </div>
            </div>
            <div className='flex flex-col gap-2'>
            <p className='text-silver'>Payment Method</p>
            <p className='font-medium'>{data.paymentmethod}</p>
            </div>
          </div>
          <div className="border p-8 rounded-xl gap-6 flex flex-col">
            <h3 className="font-semibold text-xl mb-2">Customer</h3>
            <div className='grid grid-cols-2'>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Name :</p>
                <p className='font-medium'>{data.username}</p>
              </div>
            </div>
            <div className='flex flex-wrap gap-x-8 gap-y-4'>
              <div className='flex flex-col gap-2 min-w-0'>
                <p className='text-silver'>Email</p>
                <p className='font-medium text-sm break-all'>{data.email}</p>
              </div>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Phone Number</p>
                <p className='font-medium'>{data.mobile_number}</p>
              </div>
            </div>
          </div>
          <div className="border p-8 rounded-xl gap-6 flex flex-col">
            <h3 className="font-semibold text-xl mb-2">Address</h3>
            <div>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Shipping Address</p>
                <p className='font-medium'>{data.shippingaddress.addressline1}, {data.shippingaddress.addressline2} {data.shippingaddress.city}, {data.shippingaddress.state} {data.shippingaddress.postalcode} {data.shippingaddress.country}</p>
              </div>
            </div>
            <div>
              <div className='flex flex-col gap-2'>
                <p className='text-silver'>Billing Address</p>
                <p className='font-medium'>{data.billingaddress.addressline1}, {data.billingaddress.addressline2} {data.billingaddress.city}, {data.billingaddress.state} {data.billingaddress.postalcode} {data.billingaddress.country}</p>
              </div>
            </div>
          </div>
        </div>
        
        {data.items && data.items.length > 1 && (
          <div className="p-4 mb-8 flex flex-col gap-3">
            <h3 className="font-semibold text-xl">Items in this order</h3>
            {data.items.map((it) => (
              <Link key={it.productid} href={`/product/${it.productid}`} className="flex justify-between border rounded-xl px-6 py-4 hover:bg-gray-50">
                <span className="font-medium">{it.title} <span className="text-silver">&times; {it.quantity}</span></span>
                <span className="font-semibold">{itemTotals ? shown(itemTotals[data.items!.indexOf(it)]) : money((parseFloat(it.unit_price) * it.quantity).toFixed(2))}</span>
              </Link>
            ))}
          </div>
        )}
        <div className={`p-4 mb-8 flex flex-col gap-4 ${data.items && data.items.length > 1 ? "hidden" : ""}`}>
          <div className="flex border min-h-[150px] rounded-xl px-6 py-6 items-center mb-4">
            <Link href={`/product/${data.productid}`}><img src={data.imglink} alt={data.imgalt} width={100} height={100} className="mr-10 bg-gray-50 rounded-xl"/></Link>
            <div className='flex flex-col gap-5 sm:gap-0 sm:flex-row justify-between w-full items-center'>
              <div className={`flex flex-col ${(data.sizename != null || data.colorname != null) ? 'gap-1' : 'gap-5'}`}>
                <Link href={`/product/${data.productid}`}><h4 className="font-medium text-xl">{data.title}</h4></Link>
                {data.sizename != null && <p className='text-sm font-medium'>Size: <span className='font-semibold'>{data.sizename}</span></p>}
                {data.colorname != null && <p className='text-sm font-medium'>Color: <span className='font-semibold'>{data.colorname}</span></p>}
                <p className='text-lg text-silver'>Quantity: <span className='text-black font-semibold'>{data.quantity}</span></p>
              </div>
              <p className='font-medium text-3xl'>{view ? shown(view.subtotal) : money(data.discount)}</p>
            </div>
          </div>
        </div>
        
        <div className="flex flex-col border rounded-xl px-6 py-6 gap-5">
          <div className='flex justify-between'>
            <p className='text-lg text-silver'>Subtotal</p>
            <p className='text-xl font-semibold'>{view ? shown(view.subtotal) : money(formattedSubTotal)}</p>
          </div>
          <div className='flex justify-between'>
            <p className='text-lg text-silver'>Shipping Charge</p>
            <p className='text-xl font-semibold'>{view ? shown(view.shipping) : money(formattedShipping)}</p>
          </div>
          {dataVar.current.paymentmethod==='Payment on Delivery' &&
          <div className='flex justify-between'>
            <p className='text-lg text-silver'>Payment Processing Charge</p>
            <p className='text-xl font-semibold'>{view ? shown(view.codFee) : money(stored ? storedCodFee.toFixed(2) : paymentCharge.current)}</p>
          </div>
          }
          {(!stored || storedTax > 0) && <div className='flex justify-between'>
            <p className='text-lg text-silver'>{stored ? 'Sales tax' : 'Taxes'}</p>
            <p className='text-xl font-semibold'>{view ? shown(view.tax) : money(stored ? storedTax.toFixed(2) : formattedTaxes)}</p>
          </div>}
          <div className='flex justify-between'>
            <p className='text-lg text-silver'>{stored ? `Discount${data.coupon_code ? ` (${data.coupon_code})` : ''}` : 'Discount'}</p>
            <p className='text-xl font-semibold'>{view ? shown(view.discount) : money(formattedDiscount)}</p>
          </div>
          <div className='w-full h-px bg-gray-100'></div>
          <div className='flex justify-between'>
            <p className='text-2xl font-medium'>Total</p>
            <p className='font-semibold text-2xl'>{view ? shown(view.total) : money(formattedTotalAmount)}</p>
          </div>
          {parseFloat(data.gift_card_amount ?? '0') > 0 && <div className='flex justify-between'>
            <p className='text-lg text-silver'>Paid by gift card</p>
            <p className='text-xl font-semibold'>-{view ? shown(view.giftCard) : money(giftPaid)}</p>
          </div>}
        </div>
        <OrderActions orderId={data.orderid} onChanged={fetchData}/>
      </div>}
      </div>
  )
}

export default OrderDetail