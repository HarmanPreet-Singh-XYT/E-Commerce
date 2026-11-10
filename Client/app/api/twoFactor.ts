"use server"
import { userClient } from '../../Helpers/backendClient';

type Result<T = any> = { status: number; data?: T; error?: string };
const call = async (method: 'get' | 'post', path: string, body?: object): Promise<Result> => {
  try { const r = await (await userClient()).request({ method, url: `/api/user/2fa${path}`, data: body }); return { status: r.status, data: r.data }; }
  catch (e: any) { return e.response ? { status: e.response.status, data: e.response.data, error: e.response.data?.error ?? e.response.data?.errors?.[0]?.msg } : { status: 500, error: 'Internal Server Error' }; }
};

export async function twoFactorStatus() { return call('get', ''); }
export async function twoFactorSetup(password: string) { return call('post', '/setup', { password }); }
export async function twoFactorEnable(code: string) { return call('post', '/enable', { code }); }
export async function twoFactorDisable(password: string, code: string) { return call('post', '/disable', { password, code }); }
export async function twoFactorNewCodes(password: string, code: string) { return call('post', '/recovery-codes', { password, code }); }
