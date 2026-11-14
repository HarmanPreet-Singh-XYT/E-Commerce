'use server'
import backendClient from '../../Helpers/backendClient';

export async function homeCampaigns() {
  try {
    const response = await backendClient.get('/api/campaigns?placement=home_top');
    return { status: response.status, data: response.data };
  } catch { return { status: 500, data: { campaigns: [] } }; }
}
