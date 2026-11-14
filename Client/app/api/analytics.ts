'use server'
import backendClient from '../../Helpers/backendClient';

export async function trackView(path: string, sessionId: string, referrer?: string) {
  try { await backendClient.post('/api/analytics/view', { path, sessionId, referrer }); return { status: 204 }; }
  catch { return { status: 500 }; }
}

export async function adminAnalytics(days = 30) {
  const { cookies } = await import('next/headers');
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const r = await backendClient.get(`/api/admin/analytics?days=${days}`, { headers: { 'x-user-token': token } });
    return { status: r.status, data: r.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}
