"use server"
import backendClient from '../../Helpers/backendClient';
import { setSessionCookie } from '../../Helpers/session';

export default async function signInHandler({email,password,remember,code}:{email:string,password:string,remember:boolean,code?:string}) {
  try {
    const response = await backendClient.post(`/api/user/signin/${remember}`, { email, password, ...(code ? { code } : {}) });
    // 202 means "now the authenticator code": there is no session yet.
    if (response.data.token) await setSessionCookie(response.data.token, remember);
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
};

/** The "try the demo" button: no credentials, the API picks the shared demo account. */
export async function demoSignInHandler() {
  try {
    const response = await backendClient.post(`/api/user/demo-signin`, {});
    await setSessionCookie(response.data.token, false, true);
    return { status: response.status, data: response.data };
  } catch (error: any) {
    return { status: error.response?.status ?? 500, data: error.response?.data };
  }
};
