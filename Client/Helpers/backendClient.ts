import axios from 'axios';
import { cookies, headers } from 'next/headers';

/**
 * The visitor's address, as seen by the proxy in front of Next.js, forwarded so
 * the API can rate-limit real people instead of this one server. Deploy behind
 * a proxy that overwrites X-Forwarded-For (any cloud load balancer does).
 */
async function visitorIp(): Promise<Record<string, string>> {
    try {
        const h = await headers();
        // The proxy's own header first; otherwise the LAST forwarded hop (the one our proxy appended), never the first, which the visitor can write.
        const hops = h.get('x-forwarded-for')?.split(',').map(s => s.trim()).filter(Boolean);
        const ip = h.get('x-real-ip') || hops?.[hops.length - 1] || undefined;
        return ip ? { 'x-client-ip': ip } : {};
    } catch {
        return {}; // not inside a request (build time)
    }
}

const backendClient = axios.create({
    baseURL: process.env.BACKEND_URL,
    timeout: 15000,
    headers: {
        'x-api-secret': process.env.API_SECRET,
    },
});
backendClient.interceptors.request.use(async (config) => {
    Object.entries(await visitorIp()).forEach(([k, v]) => config.headers.set(k, v));
    return config;
});

/**
 * Backend client acting as the logged-in customer. Identity comes from the
 * httpOnly session cookie, never from an argument the browser supplied, so a
 * server action can't be pointed at someone else's cart, addresses or orders.
 * (The backend independently rejects any userID that isn't the token's owner.)
 */
export async function userClient() {
    const token = (await cookies()).get('sessionhold')?.value;
    return axios.create({
        baseURL: process.env.BACKEND_URL,
        timeout: 15000,
        headers: {
            'x-api-secret': process.env.API_SECRET,
            ...(token ? { 'x-user-token': token } : {}),
            ...(await visitorIp()),
        },
    });
}

export default backendClient;
