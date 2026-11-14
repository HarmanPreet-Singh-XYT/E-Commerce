'use server'
import { cookies } from 'next/headers';
import backendClient from '../../Helpers/backendClient';

export type AffiliateResult<T = any> = { status: number; data?: T; error?: string };

async function call<T = any>(method: 'get' | 'post', path: string, body?: object, signedIn = true): Promise<AffiliateResult<T>> {
  const token = signedIn ? (await cookies()).get('sessionhold')?.value : undefined;
  if (signedIn && !token) return { status: 401, error: 'Not logged in' };
  try {
    const response = await backendClient.request({ method, url: `/api/affiliate${path}`, data: body, headers: token ? { 'x-user-token': token } : {} });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function affiliateConfig() { return call('get', '/config', undefined, false); }
export async function affiliateClick(code: string) { return call('post', '/click', { code }, false); }
export async function affiliateMe() { return call('get', '/me'); }
export async function affiliateApply(payout_details?: string) { return call('post', '/apply', { payout_details }); }
export async function affiliateStats() { return call('get', '/stats'); }
