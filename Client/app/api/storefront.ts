"use server"
import backendClient from '../../Helpers/backendClient';

type Result<T = any> = { status: number; data?: T; error?: string };
const errorOf = (error: any, fallback: string): Result => {
  if (error.response) return { status: error.response.status, data: error.response.data, error: error.response.data?.error };
  return { status: 500, error: fallback };
};

/** Products for the compare table (the server drops archived/deleted ids). */
export async function compareProducts(ids: number[]): Promise<Result> {
  try {
    const clean = [...new Set(ids.filter(n => Number.isInteger(n) && n > 0))].slice(0, 4);
    if (clean.length === 0) return { status: 400, error: 'Choose at least one product' };
    const r = await backendClient.get(`/api/compare?ids=${clean.join(',')}`);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not load the comparison'); }
}

/** Delivery services for a destination country, priced for this basket. */
export async function fetchShippingOptions(country: string, subtotal: number): Promise<Result> {
  try {
    const r = await backendClient.get(`/api/shipping/options?country=${encodeURIComponent(country)}&subtotal=${encodeURIComponent(String(subtotal))}`);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not load delivery options'); }
}

/** "Find my order" for guests: order number plus the email or phone used at checkout. */
export async function lookupGuestOrder(orderNumber: number, contact: string): Promise<Result<{ token: string }>> {
  try {
    const r = await backendClient.post('/api/track/lookup', { orderNumber, contact });
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not look up that order'); }
}

/** Reviews for a product, optionally filtered by stars and ordered. */
export async function fetchProductReviews(productID: number, sort = 'recent', rating?: number): Promise<Result> {
  try {
    const q = new URLSearchParams({ sort });
    if (rating) q.set('rating', String(rating));
    const r = await backendClient.get(`/api/reviews/${productID}?${q}`);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not load reviews'); }
}

/** Asks the store for a price on a "price on request" product. */
export async function submitQuote(body: { productid: number; quantity: number; email: string; message?: string }): Promise<Result> {
  try {
    const r = await backendClient.post('/api/quotes', body);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not send your request'); }
}

/** Accepts or declines a quote offer from the signed link (a deliberate button press, not a prefetched GET). */
export async function decideQuote(quoteid: number, token: string, decision: 'accept' | 'decline'): Promise<Result> {
  try {
    const r = await backendClient.post(`/api/quotes/${quoteid}/decision`, { token, decision });
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not record your decision'); }
}

/** Confirms a newsletter double opt-in link. */
export async function confirmNewsletter(token: string): Promise<Result> {
  try {
    const r = await backendClient.get(`/api/newsletter/confirm?token=${encodeURIComponent(token)}`);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not confirm your subscription'); }
}

/** Facet values and counts for a product list, for the current selection. */
export async function fetchFacets(query: string): Promise<Result<{ facets: { key: string; label: string; values: { value: string; label: string; count: number }[] }[] }>> {
  try {
    const r = await backendClient.get(`/api/facets${query ? `?${query}` : ''}`);
    return { status: r.status, data: r.data };
  } catch (error: any) { return errorOf(error, 'Could not load filters'); }
}
