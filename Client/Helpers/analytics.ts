import { fetchStoreInfo } from '@/app/api/storeInfo';

/**
 * Standard ecommerce events for whichever pixels the store has switched on.
 *
 * Nothing here runs before the visitor accepts analytics, and nothing here ever
 * throws: a broken tag must never cost an order. The pixels are injected by
 * AnalyticsScripts, so we only queue into whatever globals already exist.
 */

export type CartLine = {
  productid: number | string;
  title: string;
  price: number;
  quantity: number;
  colorid?: number | null;
  sizeid?: number | null;
};

export type ItemPayload = {
  currency?: string;
  value?: number;
  items: CartLine[];
  transaction_id?: string;
  shipping?: number;
  tax?: number;
  coupon?: string;
  search_term?: string;
};

const CONSENT_KEY = 'cookieConsent.v1';
let config: { ga4?: string; gtm?: string; meta?: string; tiktok?: string; plausible?: string } | null = null;
let configLoading: Promise<void> | null = null;

const consented = (): boolean => {
  try { return localStorage.getItem(CONSENT_KEY) === 'accepted'; } catch { return false; }
};

/** One fetch per page load, shared by every event. */
const loadConfig = async (): Promise<void> => {
  if (config || !consented()) return;
  if (!configLoading) {
    configLoading = fetchStoreInfo()
      .then((info: any) => { config = info?.analytics ?? {}; })
      .catch(() => { config = {}; });
  }
  await configLoading;
};

type W = Window & {
  gtag?: (...args: unknown[]) => void;
  dataLayer?: unknown[];
  fbq?: (...args: unknown[]) => void;
  ttq?: { track: (event: string, props?: Record<string, unknown>) => void };
};

const gaItems = (items: CartLine[]) => items.map(i => ({
  item_id: String(i.productid),
  item_name: i.title,
  price: Number(i.price) || 0,
  quantity: Number(i.quantity) || 1,
  ...(i.colorid || i.sizeid ? { item_variant: [i.colorid, i.sizeid].filter(Boolean).join('/') } : {}),
}));

const metaContents = (items: CartLine[]) => items.map(i => ({
  id: String(i.productid), quantity: Number(i.quantity) || 1, item_price: Number(i.price) || 0,
}));

/** Meta and TikTok use their own event names for the same thing. */
const META: Record<string, string> = {
  view_item: 'ViewContent', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout',
  add_payment_info: 'AddPaymentInfo', purchase: 'Purchase', search: 'Search',
};
const TIKTOK: Record<string, string> = {
  view_item: 'ViewContent', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout',
  add_payment_info: 'AddPaymentInfo', purchase: 'CompletePayment', search: 'Search',
};

export async function track(name: string, payload: ItemPayload): Promise<void> {
  try {
    if (!consented()) return;
    await loadConfig();
    if (!config || Object.keys(config).length === 0) return;

    const w = window as W;
    const currency = payload.currency || 'USD';
    const value = Number(payload.value) || payload.items.reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 1), 0);

    if (config.ga4 || config.gtm) {
      w.dataLayer = w.dataLayer || [];
      if (typeof w.gtag !== 'function') {
        const layer = w.dataLayer!;
        w.gtag = function gtag() { layer.push(arguments); } as unknown as W['gtag'];
      }
      w.gtag!('event', name, {
        currency, value,
        items: gaItems(payload.items),
        ...(payload.transaction_id ? { transaction_id: payload.transaction_id } : {}),
        ...(payload.shipping !== undefined ? { shipping: payload.shipping } : {}),
        ...(payload.tax !== undefined ? { tax: payload.tax } : {}),
        ...(payload.coupon ? { coupon: payload.coupon } : {}),
        ...(payload.search_term ? { search_term: payload.search_term } : {}),
      });
    }

    if (config.meta && typeof w.fbq === 'function' && META[name]) {
      w.fbq('track', META[name], {
        currency, value,
        content_ids: payload.items.map(i => String(i.productid)),
        content_type: 'product',
        contents: metaContents(payload.items),
        num_items: payload.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0),
        ...(payload.search_term ? { search_string: payload.search_term } : {}),
      });
    }

    if (config.tiktok && w.ttq && TIKTOK[name]) {
      w.ttq.track(TIKTOK[name], {
        currency, value,
        contents: payload.items.map(i => ({ content_id: String(i.productid), quantity: Number(i.quantity) || 1, price: Number(i.price) || 0 })),
        ...(payload.search_term ? { query: payload.search_term } : {}),
      });
    }
  } catch {
    /* analytics is best-effort; a lost event is cheaper than a lost sale */
  }
}

export const trackViewItem = (line: CartLine, currency?: string) =>
  track('view_item', { currency, value: Number(line.price) || 0, items: [line] });

export const trackAddToCart = (line: CartLine, currency?: string) =>
  track('add_to_cart', { currency, value: (Number(line.price) || 0) * (Number(line.quantity) || 1), items: [line] });

export const trackRemoveFromCart = (line: CartLine, currency?: string) =>
  track('remove_from_cart', { currency, value: (Number(line.price) || 0) * (Number(line.quantity) || 1), items: [line] });

export const trackBeginCheckout = (items: CartLine[], value?: number, currency?: string, coupon?: string) =>
  track('begin_checkout', { currency, value, items, coupon });

export const trackAddPaymentInfo = (items: CartLine[], value?: number, currency?: string, coupon?: string) =>
  track('add_payment_info', { currency, value, items, coupon });

export const trackSearch = (term: string) =>
  track('search', { items: [], search_term: term });

/**
 * Fires once per order. The confirmation page polls while a card payment settles,
 * so the order id is remembered to keep a refresh from reporting a second sale.
 */
export async function trackPurchase(order: {
  orderid: number | string; totalamount: number; subtotal?: number; tax_amount?: number;
  currency?: string; coupon_code?: string | null; items: CartLine[];
}): Promise<void> {
  try {
    const key = `purchase.tracked.${order.orderid}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch { /* storage unavailable: fall through and report it once */ }
  await track('purchase', {
    currency: order.currency || undefined,
    value: Number(order.totalamount) || 0,
    items: order.items,
    transaction_id: String(order.orderid),
    shipping: order.subtotal !== undefined ? Number(order.totalamount) - Number(order.subtotal) - (Number(order.tax_amount) || 0) : undefined,
    tax: Number(order.tax_amount) || 0,
    coupon: order.coupon_code || undefined,
  });
}
