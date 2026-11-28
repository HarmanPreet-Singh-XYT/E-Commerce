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
export async function adminOverview(days: number) {
  return adminRequest('get', `/stats/overview?days=${days}`);
}
export async function adminFind(q: string) {
  return adminRequest('get', `/find?q=${encodeURIComponent(q)}`);
}
export async function adminAttention() {
  return adminRequest('get', '/attention');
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
export async function adminRecordClawback(id: number, p: { amount: number; note?: string }) { return adminRequest('post', `/sellers/${id}/clawbacks`, p); }

// ---- completing create / read / update / delete
export async function adminDeleteProduct(id: number) { return adminRequest('delete', `/products/${id}`); }
export async function adminUpdateImage(imageId: number, alt: string) { return adminRequest('patch', `/images/${imageId}`, { alt }); }
export async function adminFixTracking(orderId: number, trackingnumber: string, carrier?: string) { return adminRequest('patch', `/orders/${orderId}/tracking`, { trackingnumber, carrier }); }
export async function adminAddOrderNote(orderId: number, note: string) { return adminRequest('post', `/orders/${orderId}/notes`, { note }); }
export async function adminUpdateConsignment(id: number, body: { status?: string; carrier?: string | null; trackingnumber?: string | null }) { return adminRequest('patch', `/consignments/${id}`, body); }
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

// ---- delivery services (tiers per country)
export async function adminShippingServices() { return adminRequest('get', '/shipping-services'); }
export async function adminCreateShippingService(body: { country: string; name: string; rate: number; minDays?: number; maxDays?: number; freeOver?: number | null; active?: boolean; sortOrder?: number }) { return adminRequest('post', '/shipping-services', body); }
export async function adminUpdateShippingService(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/shipping-services/${id}`, body); }
export async function adminDeleteShippingService(id: number) { return adminRequest('delete', `/shipping-services/${id}`); }

// ---- review replies
export async function adminReplyReview(id: number, reply: string) { return adminRequest('post', `/reviews/${id}/reply`, { reply }); }

// ---- product specifications (replace the whole list)
export async function adminSaveSpecs(id: number, specs: { group?: string; label: string; value: string }[]) { return adminRequest('put', `/products/${id}/specs`, { specs }); }

// ---- finance
export async function adminFinanceOverview(from?: string, to?: string) { return adminRequest('get', `/finance/overview${qs({ from, to })}`); }
export async function adminFinanceExpenses(page = 1) { return adminRequest('get', `/finance/expenses${qs({ page })}`); }
export async function adminCreateExpense(body: { category: string; description?: string; amount: number; spentOn?: string }) { return adminRequest('post', '/finance/expenses', body); }
export async function adminUpdateExpense(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/finance/expenses/${id}`, body); }
export async function adminDeleteExpense(id: number) { return adminRequest('delete', `/finance/expenses/${id}`); }
export async function adminReceivables() { return adminRequest('get', '/finance/receivables'); }
export async function adminTransactions(p: { page?: number; q?: string; method?: string } = {}) { return adminRequest('get', `/payments/transactions${qs(p)}`); }
export async function adminFinanceReports(from?: string, to?: string) { return adminRequest('get', `/finance/reports${qs({ from, to })}`); }
export async function adminFinanceInventory() { return adminRequest('get', '/finance/inventory'); }
export async function adminAbandonedCheckouts() { return adminRequest('get', '/abandoned-checkouts'); }
export async function adminDismissAbandoned(id: number) { return adminRequest('post', `/abandoned-checkouts/${id}/dismiss`, {}); }
export async function adminRemindAbandoned(id: number) { return adminRequest('post', `/abandoned-checkouts/${id}/remind`, {}); }

// ---- inventory identifiers, cost and channels
export async function adminSaveInventory(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/products/${id}/inventory`, body); }

// ---- locations, stock levels and transfers
export async function adminLocations() { return adminRequest('get', '/locations'); }
export async function adminCreateLocation(body: { name: string; address?: string; isDefault?: boolean }) { return adminRequest('post', '/locations', body); }
export async function adminUpdateLocation(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/locations/${id}`, body); }
export async function adminDeleteLocation(id: number) { return adminRequest('delete', `/locations/${id}`); }
export async function adminInventoryList(p: { q?: string; location?: number } = {}) { return adminRequest('get', `/inventory${qs(p)}`); }
export async function adminSetInventoryLevel(productid: number, locationid: number, stock: number) { return adminRequest('put', '/inventory/level', { productid, locationid, stock }); }
export async function adminTransfers() { return adminRequest('get', '/transfers'); }
export async function adminCreateTransfer(body: { fromLocationId: number; toLocationId: number; note?: string; items: { productid: number; quantity: number }[] }) { return adminRequest('post', '/transfers', body); }
export async function adminSetTransferStatus(id: number, status: string) { return adminRequest('patch', `/transfers/${id}/status`, { status }); }
export async function adminVariantPresets() { return adminRequest('get', '/variant-presets'); }
export async function adminPreorders() { return adminRequest('get', '/preorders'); }
export async function adminMarkBalancePaid(orderId: number) { return adminRequest('post', `/orders/${orderId}/balance-paid`, {}); }
export async function adminQuotes(status?: string) { return adminRequest('get', `/quotes${qs({ status })}`); }
export async function adminUpdateQuote(id: number, body: { status?: string; offeredPrice?: number | null; note?: string }) { return adminRequest('patch', `/quotes/${id}`, body); }
export async function adminInvoiceSettings() { return adminRequest('get', '/invoice-settings'); }
export async function adminSaveInvoiceSettings(body: { header?: string | null; footer?: string | null; accent?: string; showTaxId?: boolean }) { return adminRequest('put', '/invoice-settings', body); }
export async function adminCreateVariantPreset(body: { kind: 'color' | 'size'; name: string; value?: string }) { return adminRequest('post', '/variant-presets', body); }
export async function adminDeleteVariantPreset(id: number) { return adminRequest('delete', `/variant-presets/${id}`); }

// ---- phase 3: plans, onboarding, capabilities, settlements, staff
export async function adminVendorPlans() { return adminRequest('get', '/vendor-plans'); }
export async function adminCreateVendorPlan(body: Record<string, unknown>) { return adminRequest('post', '/vendor-plans', body); }
export async function adminUpdateVendorPlan(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/vendor-plans/${id}`, body); }
export async function adminDeleteVendorPlan(id: number) { return adminRequest('delete', `/vendor-plans/${id}`); }
export async function adminVendorSubscriptions() { return adminRequest('get', '/vendor-subscriptions'); }
export async function adminSetSellerPlan(id: number, body: { planid: number | null; status?: string; trialEnds?: string; currentPeriodEnd?: string }) { return adminRequest('put', `/sellers/${id}/plan`, body); }
export async function adminOnboardingSteps() { return adminRequest('get', '/onboarding-steps'); }
export async function adminCreateOnboardingStep(body: Record<string, unknown>) { return adminRequest('post', '/onboarding-steps', body); }
export async function adminUpdateOnboardingStep(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/onboarding-steps/${id}`, body); }
export async function adminDeleteOnboardingStep(id: number) { return adminRequest('delete', `/onboarding-steps/${id}`); }
export async function adminAccessRequests(status?: string) { return adminRequest('get', `/access-requests${qs({ status })}`); }
export async function adminDecideAccessRequest(id: number, status: 'approved' | 'rejected') { return adminRequest('post', `/access-requests/${id}/decision`, { status }); }
export async function adminSetSellerCapability(id: number, capability: string, enabled: boolean) { return adminRequest('patch', `/sellers/${id}/capabilities`, { capability, enabled }); }
export async function adminSellerCapabilities(id: number) { return adminRequest('get', `/sellers/${id}/capabilities`); }
export async function adminSettlements() { return adminRequest('get', '/settlements'); }
export async function adminCreateSettlement(body: { from: string; to: string }) { return adminRequest('post', '/settlements', body); }
export async function adminSettlement(id: number) { return adminRequest('get', `/settlements/${id}`); }
export async function adminSetSettlementStatus(id: number, status: 'paid' | 'cancelled', viaStripe = false) { return adminRequest('patch', `/settlements/${id}/status`, { status, viaStripe }); }
export async function adminStaffList() { return adminRequest('get', '/staff'); }
export async function adminAddStaff(body: { email: string; department?: string; permissions?: Record<string, boolean>; posAccess?: boolean }) { return adminRequest('post', '/staff', body); }
export async function adminUpdateStaff(userid: number, body: Record<string, unknown>) { return adminRequest('patch', `/staff/${userid}`, body); }
export async function adminDeleteStaff(userid: number) { return adminRequest('delete', `/staff/${userid}`); }

// ---- affiliates
export async function adminAffiliates(status?: string) { return adminRequest('get', `/affiliates${qs({ status })}`); }
export async function adminAffiliate(id: number) { return adminRequest('get', `/affiliates/${id}`); }
export async function adminDecideAffiliate(id: number, body: { status: 'approved' | 'rejected' | 'suspended'; note?: string; commission_percent?: number }) { return adminRequest('post', `/affiliates/${id}/decision`, body); }
export async function adminSetAffiliateCommission(id: number, commission_percent: number | null) { return adminRequest('put', `/affiliates/${id}/commission`, { commission_percent }); }
export async function adminApproveAffiliateConversions(id: number) { return adminRequest('post', `/affiliates/${id}/approve-conversions`, {}); }
export async function adminPayAffiliate(id: number, body: { method: string; reference?: string; note?: string }) { return adminRequest('post', `/affiliates/${id}/payouts`, body); }

// ---- loyalty
export async function adminLoyalty() { return adminRequest('get', '/loyalty'); }
export async function adminSaveLoyalty(body: Record<string, number>) { return adminRequest('put', '/loyalty', body); }

// ---- campaign banners
export async function adminCampaigns() { return adminRequest('get', '/campaigns'); }
export async function adminCreateCampaign(body: Record<string, unknown>) { return adminRequest('post', '/campaigns', body); }
export async function adminUpdateCampaign(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/campaigns/${id}`, body); }
export async function adminDeleteCampaign(id: number) { return adminRequest('delete', `/campaigns/${id}`); }

// ---- riders and dispatch
export async function adminRiders(status?: string) { return adminRequest('get', `/riders${qs({ status })}`); }
export async function adminDecideRider(id: number, status: 'approved' | 'rejected' | 'suspended', note?: string) { return adminRequest('post', `/riders/${id}/decision`, { status, note }); }
export async function adminZones() { return adminRequest('get', '/delivery-zones'); }
export async function adminCreateZone(body: Record<string, unknown>) { return adminRequest('post', '/delivery-zones', body); }
export async function adminSetZoneActive(id: number, active: boolean) { return adminRequest('patch', `/delivery-zones/${id}`, { active }); }
export async function adminDeleteZone(id: number) { return adminRequest('delete', `/delivery-zones/${id}`); }
export async function adminDispatch() { return adminRequest('get', '/dispatch'); }
export async function adminAssignDelivery(body: { orderid: number; rider_id: number; zone_id?: number }) { return adminRequest('post', '/dispatch', body); }
export async function adminUpdateAssignment(id: number, body: { status: 'assigned' | 'picked_up' | 'delivered' | 'failed'; cash_collected?: number; note?: string }) { return adminRequest('patch', `/assignments/${id}`, body); }

// ---- point of sale
export async function adminPosProducts(q = '') { return adminRequest('get', `/pos/products${qs({ q })}`); }
export async function adminPosCustomers(q = '') { return adminRequest('get', `/pos/customers${qs({ q })}`); }
export async function adminPosSale(body: { payment_method: 'cash' | 'card' | 'transfer'; customer_userid?: number; note?: string; items: { productid: number; quantity: number }[] }) { return adminRequest('post', '/pos/sale', body); }
export async function adminPosSales() { return adminRequest('get', '/pos/sales'); }

// ---- notifications, AI, social inbox
export async function adminNotifications() { return adminRequest('get', '/notifications'); }
export async function adminSetNotification(event: string, channel: string, enabled: boolean) { return adminRequest('put', '/notifications', { event, channel, enabled }); }
export async function adminMarkNotifications(notificationid?: number) { return adminRequest('post', '/notifications/read', notificationid ? { notificationid } : {}); }
export async function adminAi() { return adminRequest('get', '/ai'); }
export async function adminAiGenerate(prompt: string, kind: string) { return adminRequest('post', '/ai/generate', { prompt, kind }); }
export async function adminChannels(channel?: string) { return adminRequest('get', `/channels${qs({ channel })}`); }
export async function adminSetChannelHandled(id: number, handled: boolean) { return adminRequest('patch', `/channels/${id}`, { handled }); }
export async function adminReplyChannel(id: number, body: string) { return adminRequest('post', `/channels/${id}/reply`, { body }); }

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

// ---- email campaigns (newsletter / customer mail-outs)
export async function adminEmailCampaigns() { return adminRequest('get', '/email-campaigns'); }
export async function adminEmailCampaign(id: number) { return adminRequest('get', `/email-campaigns/${id}`); }
export async function adminCreateEmailCampaign(body: { title: string; subject: string; body: string; audience?: string }) { return adminRequest('post', '/email-campaigns', body); }
export async function adminUpdateEmailCampaign(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/email-campaigns/${id}`, body); }
export async function adminPrepareEmailCampaign(id: number) { return adminRequest('post', `/email-campaigns/${id}/prepare`, {}); }
export async function adminTestEmailCampaign(id: number, email: string) { return adminRequest('post', `/email-campaigns/${id}/test`, { email }); }
export async function adminSendEmailCampaign(id: number) { return adminRequest('post', `/email-campaigns/${id}/send`, {}); }
export async function adminSendAllEmailCampaign(id: number) { return adminRequest('post', `/email-campaigns/${id}/send-all`, {}); }
export async function adminCancelEmailCampaign(id: number) { return adminRequest('post', `/email-campaigns/${id}/cancel`, {}); }
export async function adminDeleteEmailCampaign(id: number) { return adminRequest('delete', `/email-campaigns/${id}`); }

// ---- tax rates by destination
export async function adminTaxRates() { return adminRequest('get', '/tax-rates'); }
export async function adminCreateTaxRate(body: { country: string; region?: string; taxClass: string; ratePercent: number; label?: string; effectiveFrom?: string }) { return adminRequest('post', '/tax-rates', body); }
export async function adminUpdateTaxRate(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/tax-rates/${id}`, body); }
export async function adminDeleteTaxRate(id: number) { return adminRequest('delete', `/tax-rates/${id}`); }
export async function adminSetCustomerTaxExempt(id: number, exempt: boolean, taxId?: string) { return adminRequest('post', `/customers/${id}/tax-exempt`, { exempt, taxId }); }

// ---- draft orders (phone / rep / wholesale orders written by the store)
export async function adminDrafts(status?: string) { return adminRequest('get', `/drafts${qs({ status })}`); }
export async function adminDraft(id: number) { return adminRequest('get', `/drafts/${id}`); }
export async function adminCreateDraft(body: { userid?: number; email?: string; note?: string; paymentTerms?: string; couponCode?: string }) { return adminRequest('post', '/drafts', body); }
export async function adminUpdateDraft(id: number, body: Record<string, unknown>) { return adminRequest('patch', `/drafts/${id}`, body); }
export async function adminAddDraftItem(id: number, body: { productid: number; colorid?: number; sizeid?: number; quantity?: number }) { return adminRequest('post', `/drafts/${id}/items`, body); }
export async function adminSetDraftItemQuantity(id: number, itemid: number, quantity: number) { return adminRequest('patch', `/drafts/${id}/items/${itemid}`, { quantity }); }
export async function adminRemoveDraftItem(id: number, itemid: number) { return adminRequest('delete', `/drafts/${id}/items/${itemid}`); }
export async function adminConvertDraft(id: number, markPaid = false) { return adminRequest('post', `/drafts/${id}/convert`, { markPaid }); }
export async function adminCancelDraft(id: number) { return adminRequest('post', `/drafts/${id}/cancel`, {}); }
export async function adminDeleteDraft(id: number) { return adminRequest('delete', `/drafts/${id}`); }

// ---- API keys and outbound webhooks
export async function adminApiKeys() { return adminRequest('get', '/api-keys'); }
export async function adminCreateApiKey(body: { name: string; scopes: string[]; expiresAt?: string }) { return adminRequest('post', '/api-keys', body); }
export async function adminUpdateApiKey(id: number, body: { active?: boolean; name?: string; scopes?: string[] }) { return adminRequest('patch', `/api-keys/${id}`, body); }
export async function adminDeleteApiKey(id: number) { return adminRequest('delete', `/api-keys/${id}`); }
export async function adminWebhookEndpoints() { return adminRequest('get', '/webhook-endpoints'); }
export async function adminCreateWebhookEndpoint(body: { url: string; description?: string; events?: string[] }) { return adminRequest('post', '/webhook-endpoints', body); }
export async function adminUpdateWebhookEndpoint(id: number, body: { active?: boolean; events?: string[]; url?: string }) { return adminRequest('patch', `/webhook-endpoints/${id}`, body); }
export async function adminDeleteWebhookEndpoint(id: number) { return adminRequest('delete', `/webhook-endpoints/${id}`); }
export async function adminTestWebhookEndpoint(id: number) { return adminRequest('post', `/webhook-endpoints/${id}/test`, {}); }
export async function adminDispatchWebhooks() { return adminRequest('post', '/webhook-deliveries/dispatch', {}); }

// ---- order risk (fraud / velocity review)
export async function adminRisk(p: { level?: string; held?: boolean } = {}) { return adminRequest('get', `/risk${qs(p)}`); }
export async function adminRiskOrder(id: number) { return adminRequest('get', `/risk/${id}`); }
export async function adminReviewRisk(id: number, decision: 'approve' | 'hold' | 'cancel', note?: string) { return adminRequest('post', `/risk/${id}/review`, { decision, note }); }
