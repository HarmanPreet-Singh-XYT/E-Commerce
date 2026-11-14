'use server'
import backendClient from '../../Helpers/backendClient';

export async function trackBoost(campaignid: number, kind: 'impression' | 'click') {
  try { await backendClient.post(`/api/boost/${campaignid}/event`, { kind }); return { status: 204 }; }
  catch { return { status: 500 }; }
}
