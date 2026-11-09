import backendClient from './backendClient';
import { cookies } from 'next/headers';

export type Result<T = any> = { status: number; data?: T; error?: string };

/** Calls the seller API as the logged-in user. The backend decides what that user may touch. */
export async function sellerRequest<T = any>(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object): Promise<Result<T>> {
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const response = await backendClient.request({ method, url: `/api/seller${path}`, data: body, headers: { 'x-user-token': token } });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
