"use server"
import backendClient from '../../Helpers/backendClient';

interface propForm{
  userName: string;
  email: string;
  password: string;
  mobile_number: number;
  dob: string;
  form_token?: string;
  hp_extra?: string;
}

export default async function signUpHandler({ userName, email, password, mobile_number, dob, form_token, hp_extra }:propForm,promotional:boolean) {
  try {
    const response = await backendClient.post(`/api/user/signup/${promotional}`, { userName, email, password, mobile_number, dob, form_token, hp_extra });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) {
      return { status: error.response.status, data: error.response.data };
    }
    return { status: 500, error: 'Internal Server Error' };
  }
}

/** Asks for a fresh confirmation link. The answer never depends on whether the address is registered. */
export async function resendConfirmationHandler(email: string) {
  try {
    const response = await backendClient.post(`/api/user/resend-confirmation`, { email });
    return { status: response.status };
  } catch (error: any) {
    return { status: error.response?.status ?? 500 };
  }
}
