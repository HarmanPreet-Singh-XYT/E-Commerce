"use server"
import backendClient from '../../Helpers/backendClient';

/** A signed "this form was shown at <time>" token the API asks for with sign-up, contact and seller-application forms. */
export async function getFormToken(): Promise<string> {
  try { return (await backendClient.get('/api/form-token')).data.token ?? ''; } catch { return ''; }
}
