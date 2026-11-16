import { NextRequest, NextResponse } from 'next/server';

const isProd = process.env.NODE_ENV === 'production';

// Origins the optional analytics pixels (Admin > Settings) and sign-in / payments load from.
const connect = [
    'https://api.stripe.com', 'https://accounts.google.com',
    'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.googletagmanager.com',
    'https://www.facebook.com', 'https://connect.facebook.net', 'https://analytics.tiktok.com', 'https://plausible.io',
];

/**
 * Content-Security-Policy with a per-request nonce. Only scripts that carry the nonce (Next.js's own, and the ones they load,
 * via 'strict-dynamic') may run, so an injected <script> or inline handler is refused. Host lists after 'strict-dynamic' are
 * only a fallback for very old browsers.
 */
export function proxy(request: NextRequest) {
    const nonce = btoa(crypto.randomUUID());
    const csp = [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${isProd ? '' : "'unsafe-eval'"} https://js.stripe.com https://accounts.google.com`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://accounts.google.com",
        "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
        "img-src 'self' data: blob: https:",
        `connect-src 'self' ${connect.join(' ')}`,
        "frame-src https://js.stripe.com https://hooks.stripe.com https://accounts.google.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');

    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set('Content-Security-Policy', csp);
    return response;
}

export const config = {
    matcher: [{
        source: '/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|uploads|assets).*)',
        missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }],
    }],
};
