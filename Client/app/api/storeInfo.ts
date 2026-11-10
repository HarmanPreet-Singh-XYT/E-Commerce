"use server"
import backendClient from '../../Helpers/backendClient';

/** Store-wide facts for the shop front. `freeShippingThreshold` is in the store's own currency, null when shipping is never free. */
export async function fetchStoreInfo(): Promise<{ freeShippingThreshold: number | null } | null> {
  try { return (await backendClient.get('/api/store-info')).data; } catch { return null; }
}
