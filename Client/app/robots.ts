import type { MetadataRoute } from 'next';

const base = () => process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: '*',
      allow: '/',
      // Private or transactional pages that should never appear in search results.
      disallow: ['/admin', '/seller', '/account-settings', '/orders', '/order-detail/', '/order-confirmation/', '/cart-checkout', '/cart-confirmation/', '/checkout/', '/securepayment', '/sign-in', '/sign-up', '/forgot-password', '/signed-out', '/invoice/', '/search/', '/track/', '/guest-checkout/', '/guest-cart-checkout', '/verify-email', '/unsubscribe', '/welcome'],
    }],
    sitemap: `${base()}/sitemap.xml`,
  };
}
