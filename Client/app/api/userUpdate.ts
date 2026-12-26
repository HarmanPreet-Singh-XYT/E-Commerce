"use server"
import { userClient } from '../../Helpers/backendClient';
import { setSessionCookie } from '../../Helpers/session';
import { cookies } from 'next/headers';

interface propForm{
    userID:number;
  userName: string |boolean;
  email: string |boolean;
  mobile_number: number |boolean;
  dob: string|boolean;
  password:string|boolean;
  currentPassword?:string;
  code?:string;
}
interface Address {
    addressType:string;
    contactNumber:number;
    addressLine1:string
    addressLine2:string
    city:string;
    state:string;
    country:string;
    postalCode:string;
    userName:string;
}

export async function userUpdateHandler({ userID,userName, email, mobile_number, dob,password,currentPassword,code }:propForm) {
  try {
    const response = await (await userClient()).put(`/api/update/user`, { userID, userName, email, mobile_number, dob,password,currentPassword,code });
    // Changing the password signs out every session; this one is handed a fresh token.
    if (response.data?.token) await setSessionCookie(response.data.token);
    return {status:response.status, data: response.data}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function userAddressUpdateHandler({ addressType,contactNumber,addressLine1,addressLine2,city,state,country,postalCode,userName }:Address,userID:number,addressID:number) {
    try {
      const response = await (await userClient()).put(`/api/update/user/update/address`, { userID,addressID,addressType,contactNumber,addressLine1,addressLine2,city,state,country,postalCode,userName });
      return {status:response.status, addressID: response.data?.addressid as number|undefined}
    } catch (error: any) {
      if (error.response) {
        return { status: error.response.status, data: error.response.data };
      }
      return { status: 500, error: 'Internal Server Error' };
    }
};
export async function userAddressAddHandler({ addressType,contactNumber,addressLine1,addressLine2,city,state,country,postalCode,userName }:Address,userID:number) {
  try {
    const response = await (await userClient()).post(`/api/update/user/insert/address`, { addressType,userID,contactNumber,addressLine1,addressLine2,city,state,country,postalCode,userName });
    return {status:response.status,addressID:response.data.addressid}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function userAddressDeleteHandler(addressID:number,userID:number) {
  try {
    const response = await (await userClient()).delete(`/api/update/user/delete/address`, {
      data:{ addressID, userID }
    });
    return {status:response.status}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function userAddressDefaultHandler(addressID:number,userID:number) {
  try {
    const response = await (await userClient()).post(`/api/update/user/set-default-address`,{ addressID, userID });
    return {status:response.status}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};
export async function cartQuantityHandler(cartItemID:number,productID:number,userID:number,action:string) {
  try {
    const response = await (await userClient()).post(`/api/update/user/cart-quantity`,{ cartItemID,productID,userID,action });
    return {status:response.status}
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};

export async function resendVerificationHandler() {
  try {
    const response = await (await userClient()).post(`/api/user/resend-verification`, {});
    return { status: response.status };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function exportMyDataHandler() {
  try {
    const response = await (await userClient()).post(`/api/user/export`, {}, { responseType: 'text', transformResponse: r => r });
    return { status: response.status, json: response.data as string };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function sendDeletionCodeHandler() {
  try {
    const response = await (await userClient()).post(`/api/user/delete-account/code`, {});
    return { status: response.status };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}

/** `proof` is the password, or the six-digit emailed code for accounts that have no password (Google sign-in). */
export async function deleteAccountHandler(proof: string, kind: 'password' | 'otp' = 'password', code?: string) {
  try {
    const response = await (await userClient()).post(`/api/user/delete-account`, { ...(kind === 'otp' ? { otp: proof } : { password: proof }), ...(code?.trim() ? { code: code.trim() } : {}) });
    // The account (and so the session) is gone: drop the cookie too.
    (await cookies()).delete('sessionhold');
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function emailStatusHandler() {
  try {
    const token = (await cookies()).get('sessionhold')?.value;
    if (!token) return { status: 401 };
    const response = await (await userClient()).post(`/api/user/session-check`, { token });
    return { status: response.status, verified: !!response.data?.userData?.emailVerified, promotional: !!response.data?.userData?.promotional };
  } catch (error: any) {
    return { status: error.response?.status ?? 500 };
  }
}

export async function setPromotionalHandler(promotional: boolean) {
  try {
    const response = await (await userClient()).post(`/api/user/preferences`, { promotional });
    return { status: response.status, promotional: !!response.data?.promotional };
  } catch (error: any) {
    return { status: error.response?.status ?? 500 };
  }
}
