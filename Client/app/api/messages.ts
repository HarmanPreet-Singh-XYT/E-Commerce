"use server"
import backendClient from '../../Helpers/backendClient';
import { cookies } from 'next/headers';

type Result<T = any> = { status: number; data?: T; error?: string };
type Who = 'customer' | 'seller' | 'admin';
const BASE: Record<Who, string> = { customer: '/api/messages', seller: '/api/seller/conversations', admin: '/api/admin/conversations' };

/** Calls the conversations API as the logged-in user. The backend decides which conversations that user may see. */
async function call(who: Who, method: 'get' | 'post', path: string, body?: object): Promise<Result> {
  const prefix = BASE[who];
  if (!prefix) return { status: 400, error: 'Bad request' };
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const response = await backendClient.request({ method, url: `${prefix}${path}`, data: body, headers: { 'x-user-token': token } });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error ?? error.response.data?.errors?.[0]?.msg };
    return { status: 500, error: 'Internal Server Error' };
  }
}

export async function msgList(who: Who, page = 1, closed?: boolean) {
  return call(who, 'get', `?page=${Math.max(1, Math.trunc(Number(page)) || 1)}${closed === undefined ? '' : `&closed=${closed}`}`);
}
export async function msgOpen(who: Who, id: number) { return call(who, 'get', `/${Math.trunc(Number(id))}`); }
export async function msgReply(who: Who, id: number, body: string, image?: string | null) { return call(who, 'post', `/${Math.trunc(Number(id))}/reply`, { body, image: image || undefined }); }
export async function msgClose(who: 'seller' | 'admin', id: number, closed: boolean) { return call(who, 'post', `/${Math.trunc(Number(id))}/close`, { closed }); }
export async function msgStart(d: { seller_id: number; productid?: number | null; orderid?: number | null; subject: string; body: string; image?: string | null }) { return call('customer', 'post', '', d); }
