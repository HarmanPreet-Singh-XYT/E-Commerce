'use server'
import { cookies } from 'next/headers';
import backendClient from '../../Helpers/backendClient';

async function call(method: 'get' | 'post' | 'patch', path: string, body?: object) {
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const r = await backendClient.request({ method, url: `/api/rider${path}`, data: body, headers: { 'x-user-token': token } });
    return { status: r.status, data: r.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function riderMe() { return call('get', '/me'); }
export async function riderApply(body: { phone?: string; vehicle?: string; payout_details?: string }) { return call('post', '/apply', body); }
export async function riderUpdateAssignment(id: number, body: { status: 'picked_up' | 'delivered' | 'failed'; cash_collected?: number; note?: string }) { return call('patch', `/assignments/${id}`, body); }
