"use server"
import backendClient from '../../Helpers/backendClient';
import { setSessionCookie } from '../../Helpers/session';
import { cookies } from 'next/headers';

export interface GuestForm {
  email: string; name: string; phone: string;
  /** The cart held in the browser, to be turned into the guest's server cart. */
  items?: { productID: number; colorID: number; sizeID: number; quantity: number }[];
  address: { line1: string; line2?: string; city: string; state: string; country: string; postalcode: string };
}

/** Starts an isolated guest session (2 hours) and signs the browser in to it, so the normal checkout can take over. */
export async function guestStartHandler(form: GuestForm) {
  try {
    // A signed-in shopper must never be swapped onto an isolated guest session.
    if ((await cookies()).get('sessionhold')?.value) return { status: 409, data: { error: 'You are already signed in. Continue with your account instead.' } };
    const response = await backendClient.post(`/api/guest/start`, form);
    await setSessionCookie(response.data.token, false);
    return { status: response.status };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, data: { error: 'Internal Server Error' } };
  }
}

/** Cancels or asks to return a guest order, authorised by the signed link in the confirmation email. */
export async function guestOrderAction(token: string, action: 'cancel' | 'return', reason?: string) {
  try {
    const response = await backendClient.post(`/api/track/${encodeURIComponent(token)}/${action}`, { reason });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, data: { error: 'Something went wrong. Please try again.' } };
  }
}
