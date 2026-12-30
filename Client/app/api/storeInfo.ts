"use server"
import backendClient from '../../Helpers/backendClient';

export type StoreInfo = {
  /** In the store's own currency; null when shipping is never free. */
  freeShippingThreshold: number | null;
  announcement?: { announcementText: string; announcementLink: string; announcementActive: boolean };
  maintenance?: boolean;
  analytics?: { ga4: string; gtm: string; meta: string; tiktok: string; plausible: string };
  aiConfigured?: boolean;
  demoMode?: boolean;
};

/** Store-wide facts for the shop front. */
export async function fetchStoreInfo(): Promise<StoreInfo | null> {
  try { return (await backendClient.get('/api/store-info')).data; } catch { return null; }
}
