import type { MetadataRoute } from 'next';

/**
 * Web app manifest, so the store can be installed to a phone home screen.
 *
 * Without one, a returning customer had to find the site through a browser; with it,
 * the shop sits alongside their other apps and opens without browser chrome.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: process.env.NEXT_PUBLIC_STORE_NAME || 'Store',
    short_name: (process.env.NEXT_PUBLIC_STORE_NAME || 'Store').slice(0, 12),
    description: `Shop online at ${process.env.NEXT_PUBLIC_STORE_NAME || 'our store'}.`,
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#e8607c',
    orientation: 'portrait-primary',
    icons: [
      // A single source icon is enough: browsers scale it. Kept relative so it works on
      // any domain the store is served from.
      { src: '/favicon.ico', sizes: 'any', type: 'image/x-icon' },
    ],
  };
}
