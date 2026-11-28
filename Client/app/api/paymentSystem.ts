'use server'
import { cookies } from 'next/headers';
import { userClient } from '../../Helpers/backendClient';

/** The referral code captured from an affiliate link, if the visitor followed one. */
async function affiliateCode(): Promise<string | undefined> {
  try { return (await cookies()).get('aff_ref')?.value?.slice(0, 32) || undefined; } catch { return undefined; }
}

// 4xx bodies explain themselves (out of stock, bad coupon); a 5xx body is the server's generic text, which means nothing to a shopper.
const paymentStartError = (status:number, message?:string) =>
  (status >= 500 && status !== 503) || !message ? 'We could not start card payment right now. Please try again, or choose Payment on delivery.' : message;

export default async function paymentGatewayHandler(productID:string|string[],userID:number,colorID:string|string[],sizeID:string|string[],couponCode?:string|null,giftCardCode?:string|null,quantity?:number,currency?:string,shippingServiceId?:number|null) {
  try {
    const response = await (await userClient()).post(`/api/create/payment/create-payment-intent`,{ item:productID,userID,colorID,sizeID,quantity,couponCode:couponCode||undefined,giftCardCode:giftCardCode||undefined,currency:currency||undefined,shippingServiceId:shippingServiceId||undefined,affiliateCode: await affiliateCode() });
    return {status:response.status,clientSecret:response.data.clientSecret as string,customerSessionClientSecret:(response.data.customerSessionClientSecret as string|null) ?? undefined};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, clientSecret: '', error: paymentStartError(error.response.status, error.response.data?.error) };
    }
    return { status: 500, clientSecret: '', error: 'We could not reach the payment service. Please try again.' };
  }
};
export async function checkoutProductDataHandler({productID,colorID,sizeID}:{productID:string,colorID:string,sizeID:string}) {
  try {
    const response = await (await userClient()).get(`/api/checkout/product-details/${productID}/${sizeID}/${colorID}`);
    return {status:response.status,data:response.data}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function orderStatusDataHandler({orderID}:{orderID:string|string[]}) {
  try {
    const response = await (await userClient()).get(`/api/orders/status/${orderID}`);
    return {status:response.status, data:response.data}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function paymentOnDeliveryHandler({userid, productid, colorid, sizeid, couponCode, giftCardCode, giftOnly,quantity,currency,shippingServiceId}:{currency?:string,userid:number,productid:string|string[],colorid:string|string[],sizeid:string|string[],quantity?:number,couponCode?:string|null,giftCardCode?:string|null,giftOnly?:boolean,shippingServiceId?:number|null}) {
  try {
    const response = await (await userClient()).post(`/api/payment-on-delivery/create-order`,{ userid, productid, colorid, sizeid, quantity, couponCode: couponCode || undefined, giftCardCode: giftCardCode || undefined, giftOnly: giftOnly || undefined, currency: currency || undefined, shippingServiceId: shippingServiceId || undefined, affiliateCode: await affiliateCode() });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function cardCheckoutHandler({userid, productid, colorid, sizeid, paymentid,paymentStatus}:{userid:number,productid:string|string[],colorid:string|string[],sizeid:string|string[],paymentid:string,paymentStatus:string}) {
  try {
    const response = await (await userClient()).post(`/api/card/create-order`,{ userid, productid, colorid, sizeid,paymentid,paymentStatus });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function checkoutCartProductDataHandler(userID:number) {
  try {
    const response = await (await userClient()).get(`/api/checkout-cart/product-details/${userID}`);
    return {status:response.status,data:response.data}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function cartCardCheckoutHandler(userID:number,paymentid:string,paymentstatus:string) {
  try {
    const response = await (await userClient()).post(`/api/cart-card/create-order`,{ userID,paymentid,paymentstatus });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function cartCashCheckoutHandler(userID:number,couponCode?:string|null,giftCardCode?:string|null,giftOnly?:boolean,currency?:string,shippingServiceId?:number|null) {
  try {
    const response = await (await userClient()).post(`/api/cart-payment-on-delivery/create-order`,{ userID, couponCode: couponCode || undefined, giftCardCode: giftCardCode || undefined, giftOnly: giftOnly || undefined, currency: currency || undefined, shippingServiceId: shippingServiceId || undefined, affiliateCode: await affiliateCode() });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function paymentGatewayCartHandler(userID:number,couponCode?:string|null,giftCardCode?:string|null,currency?:string,shippingServiceId?:number|null) {
  try {
    const response = await (await userClient()).post(`/api/create/cart-payment/create-payment-intent`,{ userID, couponCode: couponCode || undefined, giftCardCode: giftCardCode || undefined, currency: currency || undefined, shippingServiceId: shippingServiceId || undefined, affiliateCode: await affiliateCode() });
    return {status:response.status,clientSecret:response.data.clientSecret as string,customerSessionClientSecret:(response.data.customerSessionClientSecret as string|null) ?? undefined};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, clientSecret: '', error: paymentStartError(error.response.status, error.response.data?.error) };
    }
    return { status: 500, clientSecret: '', error: 'We could not reach the payment service. Please try again.' };
  }
};

export async function quoteHandler(p:{userid:number,quantity?:number,productid?:string|string[],colorid?:string|string[],sizeid?:string|string[],method:'cod'|'card'|'gift',couponCode?:string|null,giftCardCode?:string|null,shippingServiceId?:number|null}) {
  try {
    const response = await (await userClient()).post(`/api/checkout/quote`,{ ...p, couponCode: p.couponCode || undefined, giftCardCode: p.giftCardCode || undefined, affiliateCode: await affiliateCode() });
    return {status:response.status,data:response.data};
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, data: { error: 'Internal Server Error' } };
  }
};
