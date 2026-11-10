"use server"
import { qs, sellerRequest } from '../../Helpers/sellerRequest';
import backendClient from '../../Helpers/backendClient';

export async function sellerApply(body: Record<string, unknown>) { return sellerRequest('post', '/apply', body); }
export async function sellerMe() { return sellerRequest('get', '/me'); }
export async function sellerSaveProfile(body: Record<string, unknown>) { return sellerRequest('patch', '/me', body); }
export async function sellerStats() { return sellerRequest('get', '/stats'); }

export async function sellerProducts(p: { page?: number; q?: string; archived?: boolean; lowStock?: boolean }) { return sellerRequest('get', `/products${qs(p)}`); }

export async function sellerOrders(p: { page?: number; status?: string }) { return sellerRequest('get', `/orders${qs(p)}`); }
export async function sellerOrder(id: number) { return sellerRequest('get', `/orders/${id}`); }
export async function sellerShip(id: number, trackingnumber: string, carrier?: string) { return sellerRequest('post', `/orders/${id}/ship`, { trackingnumber, carrier }); }
export async function sellerDeliver(id: number) { return sellerRequest('post', `/orders/${id}/deliver`, {}); }

export async function sellerReturns(p: { page?: number }) { return sellerRequest('get', `/returns${qs(p)}`); }
export async function sellerUpdateReturn(id: number, status: string, note?: string) { return sellerRequest('patch', `/returns/${id}`, { status, note }); }

export async function sellerEarnings(p: { page?: number }) { return sellerRequest('get', `/earnings${qs(p)}`); }
export async function sellerPayouts() { return sellerRequest('get', '/payouts'); }
export async function sellerReviews(p: { page?: number }) { return sellerRequest('get', `/reviews${qs(p)}`); }

/** Public store page data (no sign-in needed). */
export async function publicSeller(id: number) {
  try {
    const response = await backendClient.get(`/api/sellers/${id}`);
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data };
    return { status: 500, data: undefined };
  }
}

export async function sellerCancelItems(id: number, reason: string) { return sellerRequest('post', `/orders/${id}/cancel-items`, { reason }); }
export async function sellerReturnNote(id: number, decision: 'Agree' | 'Disagree', note?: string) { return sellerRequest('put', `/returns/${id}/note`, { decision, note }); }
export async function sellerStripeOnboard() { return sellerRequest('post', '/stripe/onboard', {}); }
export async function sellerStripeStatus() { return sellerRequest('get', '/stripe/status'); }
export async function sellerFixTracking(id: number, trackingnumber: string, carrier?: string) { return sellerRequest('patch', `/orders/${id}/tracking`, { trackingnumber, carrier }); }
export async function sellerClose() { return sellerRequest('post', '/close', {}); }
export async function sellerReport(p: { from?: string; to?: string }) { return sellerRequest('get', `/report${qs(p)}`); }
export async function sellerCoupons() { return sellerRequest('get', '/coupons'); }
export async function sellerCreateCoupon(body: Record<string, unknown>) { return sellerRequest('post', '/coupons', body); }
export async function sellerSetCouponActive(id: number, active: boolean) { return sellerRequest('patch', `/coupons/${id}`, { active }); }
export async function sellerDeleteCoupon(id: number) { return sellerRequest('delete', `/coupons/${id}`); }
