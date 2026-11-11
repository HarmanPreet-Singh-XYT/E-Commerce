"use server"
import backendClient from '../../Helpers/backendClient';
import { cookies } from 'next/headers';

type Result<T = any> = { status: number; data?: T; error?: string };

/** Calls the admin API as the logged-in user. The backend re-checks the admin role on every request. */
async function adminRequest<T = any>(method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object): Promise<Result<T>> {
  const token = (await cookies()).get('sessionhold')?.value;
  if (!token) return { status: 401, error: 'Not logged in' };
  try {
    const response = await backendClient.request({
      method, url: `/api/admin${path}`, data: body, headers: { 'x-user-token': token },
    });
    return { status: response.status, data: response.data };
  } catch (error: any) {
    if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
    return { status: 500, error: 'Internal Server Error' };
  }
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export async function adminMe() {
  return adminRequest('get', '/me');
}
export async function adminStats() {
  return adminRequest('get', '/stats');
}

export async function adminOrders(p: { page?: number; status?: string; q?: string }) {
  return adminRequest('get', `/orders${qs(p)}`);
}
export async function adminOrder(id: number) {
  return adminRequest('get', `/orders/${id}`);
}
export async function adminSetOrderStatus(id: number, status: string, extra: { trackingnumber?: string; carrier?: string; note?: string } = {}) {
  return adminRequest('patch', `/orders/${id}/status`, { status, ...extra });
}
export async function adminRefund(id: number, amount?: number, note?: string) {
  return adminRequest('post', `/orders/${id}/refund`, { amount, note });
}

export async function adminProducts(p: { page?: number; q?: string; lowStock?: boolean; archived?: boolean }) {
  return adminRequest('get', `/products${qs(p)}`);
}
export async function adminUpdateProduct(id: number, fields: { title?: string; price?: number; discount?: number; stock?: number }) {
  return adminRequest('patch', `/products/${id}`, fields);
}
export async function adminAdjustStock(id: number, delta: number) {
  return adminRequest('post', `/products/${id}/stock`, { delta });
}

export async function adminReturns(p: { page?: number; status?: string }) {
  return adminRequest('get', `/returns${qs(p)}`);
}
export async function adminUpdateReturn(id: number, status: string, note?: string) {
  return adminRequest('patch', `/returns/${id}`, { status, note });
}

export async function adminCoupons() {
  return adminRequest('get', '/coupons');
}
export async function adminCreateCoupon(c: Record<string, unknown>) {
  return adminRequest('post', '/coupons', c);
}
export async function adminSetCouponActive(id: number, active: boolean) {
  return adminRequest('patch', `/coupons/${id}`, { active });
}

export async function adminGiftCards() {
  return adminRequest('get', '/gift-cards');
}
export async function adminCreateGiftCard(c: { name?: string; amount: number; expiresOn?: string; recipientEmail?: string; message?: string }) {
  return adminRequest('post', '/gift-cards', c);
}
export async function adminSetGiftCardActive(id: number, active: boolean) {
  return adminRequest('patch', `/gift-cards/${id}`, { active });
}

export async function adminArchiveProduct(id: number, archived: boolean) {
  return adminRequest('post', `/products/${id}/archive`, { archived });
}
export async function adminCreateCategory(c: { name: string; maincategory: string }) {
  return adminRequest('post', '/categories', c);
}
export async function adminRenameCategory(id: number, c: { name?: string; maincategory?: string }) {
  return adminRequest('patch', `/categories/${id}`, c);
}
export async function adminDeleteCategory(id: number) {
  return adminRequest('delete', `/categories/${id}`);
}
export async function adminCategories() {
  return adminRequest('get', '/categories');
}
export async function adminCreateProduct(p: Record<string, unknown>) {
  return adminRequest('post', '/products', p);
}

export async function adminShippingRates() {
  return adminRequest('get', '/shipping-rates');
}
export async function adminSaveShippingRate(r: { country: string; label?: string; rate: number; free_over: number | null }) {
  return adminRequest('post', '/shipping-rates', r);
}
export async function adminSetShippingRateActive(id: number, active: boolean) {
  return adminRequest('patch', `/shipping-rates/${id}`, { active });
}
export async function adminDeleteShippingRate(id: number) {
  return adminRequest('delete', `/shipping-rates/${id}`);
}

// ---- product editing
export async function adminProduct(id: number) {
  return adminRequest('get', `/products/${id}`);
}
export async function adminSaveDetails(id: number, d: { description?: string; tags?: string; categoryID?: number; isNew?: boolean; isSale?: boolean; isDiscount?: boolean; sellerID?: number | null; brandID?: number | null; returnWindowDays?: number | null; finalSale?: boolean; taxClass?: string }) {
  return adminRequest('patch', `/products/${id}/details`, d);
}
export async function adminAddImage(id: number, link: string, alt: string, primary = false) {
  return adminRequest('post', `/products/${id}/images`, { link, alt, primary });
}
export async function adminSetPrimaryImage(imageId: number) {
  return adminRequest('post', `/images/${imageId}/primary`, {});
}
export async function adminDeleteImage(imageId: number) {
  return adminRequest('delete', `/images/${imageId}`);
}
export async function adminAddColor(id: number, name: string, cls: string) {
  return adminRequest('post', `/products/${id}/colors`, { name, class: cls });
}
export async function adminUpdateColor(colorId: number, d: { name?: string; class?: string; stock?: number | null }) {
  return adminRequest('patch', `/colors/${colorId}`, d);
}
export async function adminDeleteColor(colorId: number) {
  return adminRequest('delete', `/colors/${colorId}`);
}
export async function adminAddSize(id: number, name: string, inStock: boolean) {
  return adminRequest('post', `/products/${id}/sizes`, { name, inStock });
}
export async function adminUpdateSize(sizeId: number, d: { name?: string; inStock?: boolean; stock?: number | null }) {
  return adminRequest('patch', `/sizes/${sizeId}`, d);
}
export async function adminDeleteSize(sizeId: number) {
  return adminRequest('delete', `/sizes/${sizeId}`);
}

// ---- people & inbox
export async function adminCustomers(p: { page?: number; q?: string }) {
  return adminRequest('get', `/customers${qs(p)}`);
}
export async function adminMessages(p: { page?: number; status?: string }) {
  return adminRequest('get', `/messages${qs(p)}`);
}
export async function adminSetMessageHandled(id: number, handled: boolean) {
  return adminRequest('patch', `/messages/${id}`, { handled });
}

// ---- storefront content
export async function adminList(kind: 'banners' | 'articles' | 'deals' | 'sellers') { return adminRequest('get', `/${kind}`); }
export async function adminCreateItem(kind: 'banners' | 'articles' | 'deals' | 'sellers', body: Record<string, unknown>) { return adminRequest('post', `/${kind}`, body); }
export async function adminUpdateItem(kind: 'banners' | 'articles' | 'deals' | 'sellers', id: number, body: Record<string, unknown>) { return adminRequest('patch', `/${kind}/${id}`, body); }
export async function adminDeleteItem(kind: 'banners' | 'articles' | 'deals' | 'sellers', id: number) { return adminRequest('delete', `/${kind}/${id}`); }

// ---- reviews
export async function adminReviews(p: { page?: number; q?: string; rating?: number }) { return adminRequest('get', `/reviews${qs(p)}`); }
export async function adminDeleteReview(id: number) { return adminRequest('delete', `/reviews/${id}`); }

// ---- customer accounts
export async function adminCustomer(id: number) { return adminRequest('get', `/customers/${id}`); }
export async function adminResetTwoFactor(id: number) { return adminRequest('post', `/customers/${id}/reset-2fa`, {}); }
export async function adminSetCustomerRole(id: number, role: 'customer' | 'support' | 'admin') { return adminRequest('patch', `/customers/${id}/role`, { role }); }
export async function adminSetCustomerDisabled(id: number, disabled: boolean) { return adminRequest('post', `/customers/${id}/disabled`, { disabled }); }
export async function adminResendVerification(id: number) { return adminRequest('post', `/customers/${id}/resend-verification`, {}); }
export async function adminAssignCoupon(couponId: number, userid: number) { return adminRequest('post', `/coupons/${couponId}/assign`, { userid }); }

// ---- coupons / gift cards: edit
export async function adminEditCoupon(id: number, body: Record<string, unknown>) { return adminRequest('put', `/coupons/${id}`, body); }
export async function adminDeleteCoupon(id: number) { return adminRequest('delete', `/coupons/${id}`); }
export async function adminEditGiftCard(id: number, body: { name?: string; expiresOn?: string; recipientEmail?: string; message?: string }) { return adminRequest('put', `/gift-cards/${id}`, body); }
export async function adminAdjustGiftCard(id: number, delta: number) { return adminRequest('post', `/gift-cards/${id}/adjust`, { delta }); }

// ---- settings and logs
export async function adminSettings() { return adminRequest('get', '/settings'); }
export async function adminSaveSettings(body: Record<string, number | string | null>) { return adminRequest('put', '/settings', body); }
export async function adminAuditLog(p: { page?: number; q?: string }) { return adminRequest('get', `/audit-log${qs(p)}`); }
export async function adminEmailLog(p: { page?: number; q?: string; status?: string }) { return adminRequest('get', `/email-log${qs(p)}`); }

// ---- marketplace sellers
export async function adminSeller(id: number) { return adminRequest('get', `/sellers/${id}`); }
export async function adminSetSellerStatus(id: number, status: 'approved' | 'rejected' | 'suspended', note?: string) { return adminRequest('post', `/sellers/${id}/status`, { status, note }); }
export async function adminSetSellerCommission(id: number, commission_percent: number | null) { return adminRequest('put', `/sellers/${id}/commission`, { commission_percent }); }
export async function adminRecordPayout(id: number, p: { amount: number; method?: string; viaStripe?: boolean; reference?: string; note?: string }) { return adminRequest('post', `/sellers/${id}/payouts`, p); }

// ---- completing create / read / update / delete
export async function adminDeleteProduct(id: number) { return adminRequest('delete', `/products/${id}`); }
export async function adminUpdateImage(imageId: number, alt: string) { return adminRequest('patch', `/images/${imageId}`, { alt }); }
export async function adminFixTracking(orderId: number, trackingnumber: string, carrier?: string) { return adminRequest('patch', `/orders/${orderId}/tracking`, { trackingnumber, carrier }); }
export async function adminAddOrderNote(orderId: number, note: string) { return adminRequest('post', `/orders/${orderId}/notes`, { note }); }
export async function adminDeleteOrderNote(orderId: number, historyId: number) { return adminRequest('delete', `/orders/${orderId}/notes/${historyId}`); }
export async function adminUnassignCoupon(couponId: number, userId: number) { return adminRequest('delete', `/coupons/${couponId}/assign/${userId}`); }
export async function adminDeleteGiftCard(id: number) { return adminRequest('delete', `/gift-cards/${id}`); }
export async function adminDeleteMessage(id: number) { return adminRequest('delete', `/messages/${id}`); }
export async function adminEditCustomer(id: number, body: { username?: string; mobile_number?: string; email?: string; dob?: string }) { return adminRequest('patch', `/customers/${id}`, body); }
export async function adminDeleteCustomer(id: number) { return adminRequest('delete', `/customers/${id}`); }
export async function adminEditSeller(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/sellers/${id}`, body); }

export async function adminSetVariant(id: number, colorid: number, sizeid: number, d: { stock?: number | null; price?: number | null }) {
  return adminRequest('put', `/products/${id}/variants`, { colorid, sizeid, ...d });
}


export async function adminImportProducts(csv: string) { return adminRequest('post', '/products/import', { csv }); }
export async function adminDuplicateProduct(id: number) { return adminRequest('post', `/products/${id}/duplicate`, {}); }

export async function adminCurrencies() { return adminRequest('get', '/currencies'); }
export async function adminUpdateCurrency(code: string, d: { rate?: number; enabled?: boolean; name?: string }) { return adminRequest('put', `/currencies/${code}`, d); }
export async function adminAddCurrency(d: { code: string; name: string; rate: number; decimals: 0 | 2 }) { return adminRequest('post', '/currencies', d); }
export async function adminRefreshRates() { return adminRequest('post', '/currencies/refresh', {}); }

// ---- brands, collections, search insights, newsletter, email resend
export async function adminBrands() { return adminRequest('get', '/brands'); }
export async function adminCreateBrand(body: Record<string, unknown>) { return adminRequest('post', '/brands', body); }
export async function adminUpdateBrand(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/brands/${id}`, body); }
export async function adminDeleteBrand(id: number) { return adminRequest('delete', `/brands/${id}`); }
export async function adminCollections() { return adminRequest('get', '/collections'); }
export async function adminSaveCollection(id: number | null, body: { name?: string; description?: string; active?: boolean; productIds?: string }) {
  const { productIds, ...fields } = body;
  const saved = id === null ? await adminRequest('post', '/collections', fields) : await adminRequest('patch', `/collections/${id}`, fields);
  if (saved.status >= 300 || productIds === undefined) return saved;
  const ids = productIds.split(/[\s,]+/).filter(Boolean).map(Number);
  if (ids.some(n => !Number.isInteger(n) || n < 1)) return { status: 400, error: 'Product IDs must be whole numbers separated by commas' };
  return adminRequest('put', `/collections/${saved.data.collection.collectionid}/products`, { productIDs: ids });
}
export async function adminDeleteCollection(id: number) { return adminRequest('delete', `/collections/${id}`); }
export async function adminSearchInsights(days = 30) { return adminRequest('get', `/search-insights${qs({ days })}`); }
export async function adminNewsletter() { return adminRequest('get', '/newsletter'); }
export async function adminResendEmail(id: number) { return adminRequest('post', `/email-log/${id}/resend`, {}); }
