"use server"
import backendClient from '../../Helpers/backendClient';
import { setSessionCookie } from '../../Helpers/session';

export default async function authDataHandler(code:string) {
  try {
    const response = await backendClient.post(`/api/auth/google`,{code});
    await setSessionCookie(response.data.token)
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
}

/** Finishes a first-time Google sign-up (phone + birthday) and signs the browser in. */
export async function googleCompleteHandler(form: { signupToken: string; mobile_number: string; dob: string; promotional: boolean }) {
  try {
    const response = await backendClient.post(`/api/auth/google/complete`, form);
    await setSessionCookie(response.data.token);
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, data: { error: 'Internal Server Error' } };
  }
}
