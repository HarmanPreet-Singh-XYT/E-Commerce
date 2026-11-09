/**
 * Pictures uploaded through the admin or seller screens exist in several sizes (`<id>.webp` is the full one, `_w400` and
 * `_w800` are smaller, `_og.jpg` is a 1200x630 crop for social sharing). Pictures pasted as links from other sites exist in one.
 */
const UPLOAD = /^\/uploads\/([a-f0-9]{32})\.webp$/;

/** The size-aware attributes for an <img>: the browser downloads the smallest copy that is sharp enough for its slot. */
export function imgProps(src: string | null | undefined, sizes: string, opts: { eager?: boolean } = {}) {
  const m = src ? UPLOAD.exec(src) : null;
  return {
    src: src || undefined,
    ...(m ? { srcSet: `/uploads/${m[1]}_w400.webp 400w, /uploads/${m[1]}_w800.webp 800w, ${src} 1600w`, sizes } : {}),
    loading: opts.eager ? ('eager' as const) : ('lazy' as const),
    decoding: 'async' as const,
  };
}

export const siteBase = () => (process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000').replace(/\/$/, '');

/** An address the outside world (Facebook, X, Google, WhatsApp...) can fetch. */
export const absolute = (src: string | null | undefined): string | undefined =>
  !src ? undefined : /^https?:\/\//.test(src) ? src : src.startsWith('/') ? `${siteBase()}${src}` : undefined;

/** The picture to show when a page is shared: the 1200x630 crop for uploads, the link itself for pictures hosted elsewhere. */
export function socialImage(src: string | null | undefined, alt?: string | null) {
  const m = src ? UPLOAD.exec(src) : null;
  if (m) return { url: `${siteBase()}/uploads/${m[1]}_og.jpg`, width: 1200, height: 630, alt: alt || undefined };
  const url = absolute(src);
  return url ? { url, alt: alt || undefined } : undefined;
}

export const CURRENCY = (process.env.NEXT_PUBLIC_CURRENCY || 'USD').toUpperCase();
