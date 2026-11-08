"use server"
import backendClient from '../../Helpers/backendClient';

export default async function unsubscribeHandler(token: string) {
  try {
    const response = await backendClient.post(`/api/user/unsubscribe`, { token });
    return { status: response.status };
  } catch (error: any) {
    return { status: error.response?.status ?? 500 };
  }
}
