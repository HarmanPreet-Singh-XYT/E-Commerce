const isProd = process.env.NODE_ENV === 'production';

// Baseline browser protections. The Content-Security-Policy is built per request in proxy.ts, because it carries a
// fresh nonce that lets only our own scripts run.
const securityHeaders = [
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
