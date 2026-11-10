"use server"
import backendClient from '../../Helpers/backendClient';

/** The currencies a shopper can see prices in (store currency first, rates include the conversion markup). Null if unavailable. */
export async function fetchCurrencies(): Promise<{ base: string; currencies: { code: string; name: string; rate: number; decimals: 0 | 2; base: boolean }[] } | null> {
  try { return (await backendClient.get('/api/currencies')).data; } catch { return null; }
}
