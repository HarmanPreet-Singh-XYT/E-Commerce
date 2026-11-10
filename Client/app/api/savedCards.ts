"use server"
import { userClient } from '../../Helpers/backendClient';

type Result<T = any> = { status: number; data?: T; error?: string };
const call = async (method: 'get' | 'delete', path: string): Promise<Result> => {
  try { const r = await (await userClient()).request({ method, url: `/api/user/saved-cards${path}` }); return { status: r.status, data: r.data }; }
  catch (e: any) { return e.response ? { status: e.response.status, data: e.response.data, error: e.response.data?.error } : { status: 500, error: 'Internal Server Error' }; }
};
export async function savedCardsList() { return call('get', ''); }
export async function savedCardRemove(id: string) { return call('delete', `/${encodeURIComponent(id)}`); }
