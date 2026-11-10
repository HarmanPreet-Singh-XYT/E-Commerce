"use server"
import backendClient, { userClient } from '../../Helpers/backendClient';

type Result<T = any> = { status: number; data?: T; error?: string };
const wrap = async (fn: () => Promise<{ status: number; data: any }>): Promise<Result> => {
  try { const r = await fn(); return { status: r.status, data: r.data }; }
  catch (e: any) { return e.response ? { status: e.response.status, data: e.response.data, error: e.response.data?.error } : { status: 500, error: 'Internal Server Error' }; }
};

export async function wishlistShareStatus() { return wrap(async () => (await userClient()).get('/api/user/wishlist/share')); }
export async function wishlistShareOn() { return wrap(async () => (await userClient()).post('/api/user/wishlist/share', {})); }
export async function wishlistShareOff() { return wrap(async () => (await userClient()).delete('/api/user/wishlist/share')); }
export async function sharedWishlist(token: string) { return wrap(async () => backendClient.get(`/api/wishlist/shared/${encodeURIComponent(token)}`)); }
