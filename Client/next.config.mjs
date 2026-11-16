const isProd = process.env.NODE_ENV === 'production';

// Baseline browser protections. The CSP is deliberately not "strict": Next.js
// inlines bootstrap scripts, Stripe.js needs its own origins, and product
// images come from arbitrary https hosts the admin chooses.
// Origins the optional analytics pixels (Admin > Settings) load from after consent.
const pixelScripts = [
    'https://js.stripe.com', 'https://accounts.google.com',
    'https://www.googletagmanager.com', 'https://connect.facebook.net', 'https://analytics.tiktok.com', 'https://plausible.io',
];
const pixelConnect = [
    'https://api.stripe.com', 'https://accounts.google.com',
    'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.googletagmanager.com',
    'https://www.facebook.com', 'https://connect.facebook.net', 'https://analytics.tiktok.com', 'https://plausible.io',
];

const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${isProd ? '' : "'unsafe-eval'"} ${[...pixelScripts].join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://accounts.google.com",
    "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${pixelConnect.join(' ')}`,
    "frame-src https://js.stripe.com https://hooks.stripe.com https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
    { key: 'Content-Security-Policy', value: csp },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com")' },
    ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: false,
    poweredByHeader: false,
    images: {
        remotePatterns: [],
    },
    output:'standalone',
    async headers() {
        return [
            { source: '/:path*', headers: securityHeaders },
            // Admin and account pages must never be cached or indexed.
            { source: '/admin/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }, { key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
        ];
    },
};

export default nextConfig;
