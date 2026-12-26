import React, { useEffect, useRef, useState } from "react";
import {
  PaymentElement,
  useStripe,
  useElements
} from "@stripe/react-stripe-js";
import { useRouter } from "next/navigation";
import { cartCardCheckoutHandler } from "@/app/api/paymentSystem";
export default function CartCheckoutForm({orderID,userID,beforePay,onPaymentInfo}:{orderID:number,userID:number,beforePay?:()=>Promise<boolean>|boolean,onPaymentInfo?:()=>void}) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const orderid = useRef(0);
  const orderCreationError = useRef(false);
  const [message, setMessage] = useState<null|string>(null);
  const [isLoading, setIsLoading] = useState(false);
  // Money has left the customer's card but we could not record the order: they must not pay again.
  const [paidNoOrder, setPaidNoOrder] = useState(false);
  async function createOrder(paymentid:string,paymentStatus:string){
    setIsLoading(true);
    const createOrder = await cartCardCheckoutHandler(userID,paymentid,paymentStatus)
    switch (createOrder.status) {
        case 200:
            orderid.current=createOrder.data.orderid;
            setIsLoading(false);
            router.push(`/cart-confirmation/${createOrder.status}?order=${createOrder.data.orderid}`)
            break;
        default:
            orderCreationError.current=true;
            {
              const err: string = createOrder.data?.error ?? '';
              if (/refund/i.test(err)) setMessage(err);
              else {
                setPaidNoOrder(true);
                setMessage(`${err ? err + ' ' : ''}Your payment went through, so please do not pay again. Your order is being finalised: check Your orders in a minute, and contact support if it does not appear.`);
              }
            }
            setIsLoading(false);
            break;
    }
  }
  useEffect(() => {
    if (!stripe) {
      return;
    }

    const clientSecret = new URLSearchParams(window.location.search).get(
      "payment_intent_client_secret"
    );

    if (!clientSecret) {
      return;
    }
    stripe.retrievePaymentIntent(clientSecret).then(async ({ paymentIntent }) => {
        if( paymentIntent != undefined )
      switch (paymentIntent.status) {
        case "succeeded":
          setMessage("Payment succeeded!");
          await createOrder(paymentIntent.id, 'Succeeded');
          break;
        case "processing":
          setMessage("Your payment is processing.");
          await createOrder(paymentIntent.id, 'Processing');
          break;
        case "requires_payment_method":
          setMessage("Your payment was not successful, please try again.");
          break;
        default:
          setMessage("Something went wrong.");
          break;
      }
    });
  }, [stripe]);

  // const handleSubmit = async (e:React.FormEvent<HTMLFormElement>) => {
  //   e.preventDefault();
  //   if (!stripe || !elements) {
  //     // Stripe.js hasn't yet loaded.
  //     // Make sure to disable form submission until Stripe.js has loaded.
  //     return;
  //   }
  //   setIsLoading(true);

  //   const { error } = await stripe.confirmPayment({
  //     elements,
  //     confirmParams: {
  //       // Make sure to change this to your payment completion page
  //       return_url: `${process.env.NEXT_PUBLIC_DOMAIN}/order-confirmation/${orderID}`,
        
  //     },
  //   })
  //   // This point will only be reached if there is an immediate error when
  //   // confirming the payment. Otherwise, your customer will be redirected to
  //   // your `return_url`. For some payment methods like iDEAL, your customer will
  //   // be redirected to an intermediate site first to authorize the payment, then
  //   // redirected to the `return_url`.
  //   if (error.type === "card_error" || error.type === "validation_error") {
  //     error.message && setMessage(error.message);
  //   } else {
  //     setMessage("An unexpected error occurred.");
  //   }

  //   setIsLoading(false);
  // };
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!stripe || !elements) {
      // Stripe.js hasn't yet loaded.
      // Make sure to disable form submission until Stripe.js has loaded.
      return;
    }
    setIsLoading(true);
    // The order ships to the saved address, so an edit in the form has to land before the card is charged.
    if (beforePay && (await beforePay()) === false) { setIsLoading(false); return; }
    // The customer has committed to paying: that is the moment to tell the pixels, before the redirect.
    onPaymentInfo?.();

    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/cart-checkout`,
      },
      redirect: 'if_required', // This ensures that if a redirect is needed, it will handle it
    });

    if (error) {
      if (error.type === "card_error" || error.type === "validation_error") {
        error.message && setMessage(error.message);
      } else {
        setMessage("An unexpected error occurred.");
      }
      setIsLoading(false);
      return;
    }

    if (paymentIntent) {
      switch (paymentIntent.status) {
        case "succeeded":
          setMessage("Payment succeeded!");
          await createOrder(paymentIntent.id, 'Succeeded');
          break;
        case "processing":
          setMessage("Your payment is processing.");
          await createOrder(paymentIntent.id, 'Processing');
          break;
        case "requires_payment_method":
          setMessage("Your payment was not successful, please try again.");

          break;
        default:
          setMessage("Something went wrong.");
          break;
      }
    }

    setIsLoading(false);
  };

  const paymentElementOptions:{layout:'tabs'} = {
    layout: "tabs"
  }

  return (
    <form id="payment-form" onSubmit={handleSubmit}>

      <PaymentElement id="payment-element" options={paymentElementOptions} />
      <button disabled={isLoading || !stripe || !elements || paidNoOrder} type="submit" id="submit" className="flex mt-5 w-full items-center justify-center rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-800 focus:outline-hidden focus:ring-4  focus:ring-primary-300">
        <span>
          {isLoading ? <div className="relative"><div className=''>
        <div className='shadow-sm rounded-xl w-[120px] mx-auto'>
            <div className="border-gray-300 my-auto mx-auto h-8 w-8 animate-spin rounded-full border-8 border-t-primary-600" />
        </div>
        
    </div></div> : "Pay now"}
        </span>
      </button>
      {/* Show any error or success messages */}
      {message && <div id="payment-message"><p role="status" className={`ml-16 font-bold ${/succeeded|processing/i.test(message) && !paidNoOrder ? 'text-green-600' : 'text-red-500'}`}>{message}</p>{paidNoOrder && <a href="/orders" className="ml-16 text-sm font-medium text-primary-700 underline">Go to your orders</a>}</div>}
    </form>
  );
}