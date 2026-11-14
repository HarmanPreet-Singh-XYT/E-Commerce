'use server'
import { cookies } from 'next/headers';
import backendClient from '../../Helpers/backendClient';

export async function referralMe() {
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const response = await backendClient.get('/api/referral/me', { headers: { 'x-user-token': token } });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}
