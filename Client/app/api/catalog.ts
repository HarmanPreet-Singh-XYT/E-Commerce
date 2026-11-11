"use server"
import backendClient from '../../Helpers/backendClient';

type Result = { status: number; data?: any; error?: string };
const get = async (url: string): Promise<Result> => {
  try { const r = await backendClient.get(url); return { status: r.status, data: r.data }; }
  catch (error: any) { return error.response ? { status: error.response.status, data: error.response.data, error: error.response.data?.error } : { status: 500, error: 'Internal Server Error' }; }
};
const post = async (url: string, body: object): Promise<Result> => {
  try { const r = await backendClient.post(url, body); return { status: r.status, data: r.data }; }
  catch (error: any) { return error.response ? { status: error.response.status, data: error.response.data, error: error.response.data?.error } : { status: 500, error: 'Internal Server Error' }; }
};

export async function fetchBrands() { return get('/api/brands'); }
export async function fetchBrandProducts(slug: string) { return get(`/api/brands/${encodeURIComponent(slug)}/products`); }
export async function fetchCollections() { return get('/api/collections'); }
export async function fetchCollectionProducts(slug: string) { return get(`/api/collections/${encodeURIComponent(slug)}/products`); }
export async function fetchSuggestions(q: string) { return get(`/api/search/suggest?q=${encodeURIComponent(q)}`); }
export async function subscribeNewsletter(email: string) { return post('/api/newsletter/subscribe', { email }); }
export async function unsubscribeNewsletter(token: string) { return post('/api/newsletter/unsubscribe', { token }); }
