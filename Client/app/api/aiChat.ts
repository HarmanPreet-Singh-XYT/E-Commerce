'use server'
import backendClient from '../../Helpers/backendClient';

export async function askAssistant(session: string, message: string) {
  try {
    const r = await backendClient.post('/api/ai/chat', { session, message });
    return { status: r.status, data: r.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'The assistant is unavailable right now.' };
  }
}
