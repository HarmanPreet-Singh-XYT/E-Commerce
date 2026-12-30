"use server"
import { cookies } from 'next/headers';
import { userClient } from '../../Helpers/backendClient';
export default async function signOutHandler() {
  const cookieStore = await cookies();
  const cookie = cookieStore.get('sessionhold');
  if(!cookie) return false;
  try {
    // Revoke the server-side token too, so a copied cookie stops working.
    await (await userClient()).post(`/api/user/logout`, {});
  } catch { /* still clear the browser cookie below */ }
  try {
    cookieStore.delete('sessionhold');
    cookieStore.delete('demo');
    return true;
  } catch (error) {
    return false;
  }
};