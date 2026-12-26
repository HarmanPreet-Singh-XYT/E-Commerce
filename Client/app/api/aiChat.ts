'use server'
import { userClient } from '../../Helpers/backendClient';

export async function askAssistant(session: string, message: string) {
  try {
    // Sent as the signed-in shopper (if any) so the assistant can see their own cart and orders; guests still get the catalogue chat.
    const r = await (await userClient()).post('/api/ai/chat', { session, message });
    return { status: r.status, data: r.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'The assistant is unavailable right now.' };
  }
}
