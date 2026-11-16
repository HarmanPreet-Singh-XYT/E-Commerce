import { client } from '../data/DB';

/**
 * Commerce settings, read at call time so tests (and ops) can change env
 * without restarting module state. A value saved from the admin panel
 * (settings table) wins over the environment variable, which wins over the default.
 */
const num = (v: string | undefined, fallback: number) => {
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Admin-editable keys and the environment variable each falls back to. */
export const SETTINGS = {
  shippingFlat: 'SHIPPING_FLAT',
  freeShippingThreshold: 'FREE_SHIPPING_THRESHOLD',
  codFee: 'COD_FEE',
  taxRatePercent: 'TAX_RATE_PERCENT',
  taxReducedPercent: 'TAX_RATE_REDUCED_PERCENT',
  riskMediumThreshold: 'RISK_MEDIUM_THRESHOLD',
  riskHighThreshold: 'RISK_HIGH_THRESHOLD',
  riskHoldThreshold: 'RISK_HOLD_THRESHOLD',
  returnWindowDays: 'RETURN_WINDOW_DAYS',
  lowStockThreshold: 'LOW_STOCK_THRESHOLD',
  deliveryDays: 'DELIVERY_DAYS',
  commissionPercent: 'COMMISSION_PERCENT',
  fxMarkupPercent: 'FX_MARKUP_PERCENT',
  newsletterDoubleOptIn: 'NEWSLETTER_DOUBLE_OPT_IN',
  vendorRegistrationOpen: 'VENDOR_REGISTRATION_OPEN',
  vendorRequirePlan: 'VENDOR_REQUIRE_PLAN',
  affiliateCommissionPercent: 'AFFILIATE_COMMISSION_PERCENT',
  affiliateCookieDays: 'AFFILIATE_COOKIE_DAYS',
  referralRewardCredit: 'REFERRAL_REWARD_CREDIT',
  referralFriendCredit: 'REFERRAL_FRIEND_CREDIT',
  referralMinOrder: 'REFERRAL_MIN_ORDER',
  storeCreditMaxPercent: 'STORE_CREDIT_MAX_PERCENT',
  maintenanceMode: 'MAINTENANCE_MODE',
  settlementScheduleDays: 'SETTLEMENT_SCHEDULE_DAYS',
} as const;
export type SettingKey = keyof typeof SETTINGS;

/** Free-text store settings (announcement bar, etc.). Values saved from the admin panel win over the environment. */
export const TEXT_SETTINGS = {
  announcementText: 'ANNOUNCEMENT_TEXT',
  announcementLink: 'ANNOUNCEMENT_LINK',
  announcementActive: 'ANNOUNCEMENT_ACTIVE',
  ga4Id: 'GA4_ID',
  gtmId: 'GTM_ID',
  metaPixelId: 'META_PIXEL_ID',
  tiktokPixelId: 'TIKTOK_PIXEL_ID',
  plausibleDomain: 'PLAUSIBLE_DOMAIN',
} as const;
export type TextSettingKey = keyof typeof TEXT_SETTINGS;
const truthy = (v: string | undefined, fallback = false) => v === undefined || v === '' ? fallback : ['1', 'true', 'on', 'yes'].includes(v.toLowerCase());

let overrides = new Map<string, string>();

/** Reads saved settings into memory (config is read synchronously all over the checkout code). */
export const loadSettings = async (): Promise<void> => {
  const { rows } = await client.query(`SELECT key, value FROM settings`);
  overrides = new Map(rows.map(r => [r.key as string, r.value as string]));
};
export const setOverride = (key: string, value: string | null) => { if (value === null) overrides.delete(key); else overrides.set(key, value); };
export const clearOverrides = () => { overrides = new Map(); };
export const hasOverride = (key: string) => overrides.has(key);

const raw = (key: SettingKey): string | undefined => (overrides.has(key) ? overrides.get(key) : process.env[SETTINGS[key]]);

export const getConfig = () => ({
  currency: (process.env.CURRENCY || 'usd').toLowerCase(),
  shippingFlat: num(raw('shippingFlat'), 5),
  /** Orders at or above this (after discounts) ship free. Unset (or saved blank) = never. */
  freeShippingThreshold: raw('freeShippingThreshold') ? num(raw('freeShippingThreshold'), Infinity) : Infinity,
  codFee: num(raw('codFee'), 15),
  /** Percentage, e.g. 8.5 for 8.5%. */
  taxRatePercent: num(raw('taxRatePercent'), 0),
  /** Rate for products in the "reduced" tax class ("zero" is always 0). */
  taxReducedPercent: num(raw('taxReducedPercent'), 0),
  /** Order risk score at which an order is called medium / high, and at which it is held. */
  riskMediumThreshold: num(raw('riskMediumThreshold'), 30),
  riskHighThreshold: num(raw('riskHighThreshold'), 60),
  riskHoldThreshold: num(raw('riskHoldThreshold'), 70),
  returnWindowDays: num(raw('returnWindowDays'), 30),
  lowStockThreshold: num(raw('lowStockThreshold'), 10),
  deliveryDays: num(raw('deliveryDays'), 5),
  /** Share of each seller item's price the store keeps (a seller can have their own rate). */
  commissionPercent: num(raw('commissionPercent'), 10),
  /** Added on top of the exchange rate when pricing in another currency, to cover the card network's conversion cost. */
  fxMarkupPercent: num(raw('fxMarkupPercent'), 0),
  /** Ask a new newsletter subscriber to click a link before they count as joined. On by default. */
  newsletterDoubleOptIn: truthy(raw('newsletterDoubleOptIn'), true),
  /** Whether new sellers can apply at all. */
  vendorRegistrationOpen: (raw('vendorRegistrationOpen') ?? '1') !== '0',
  /** Whether an application must choose a vendor plan. */
  vendorRequirePlan: (raw('vendorRequirePlan') ?? '0') === '1',
  /** Default share of a referred order's goods value an affiliate earns. */
  affiliateCommissionPercent: num(raw('affiliateCommissionPercent'), 10),
  /** How long a referral link keeps credit for a later order. */
  affiliateCookieDays: num(raw('affiliateCookieDays'), 30),
  /** Store credit the referrer earns when their friend's first order qualifies. */
  referralRewardCredit: num(raw('referralRewardCredit'), 10),
  /** Store credit the friend gets after that same first order. */
  referralFriendCredit: num(raw('referralFriendCredit'), 5),
  /** The friend's first order must reach this goods value before either reward is given. */
  referralMinOrder: num(raw('referralMinOrder'), 25),
  /** The most of an order (in percent) that can be paid with store credit. */
  storeCreditMaxPercent: num(raw('storeCreditMaxPercent'), 50),
  /** 1 shows the maintenance screen to shoppers; the admin area stays reachable. */
  maintenanceMode: (raw('maintenanceMode') ?? '0') === '1',
  /** 0 = settlement runs stay manual; a positive number creates a draft every N days. */
  settlementScheduleDays: num(raw('settlementScheduleDays'), 0),
});

/** A free-text setting: what the admin saved, else the environment value, else the fallback. */
export const getTextSetting = (key: TextSettingKey): string =>
  overrides.has(key) ? overrides.get(key)! : (process.env[TEXT_SETTINGS[key]] ?? '');

export const getStoreText = () => ({
  announcementText: getTextSetting('announcementText'),
  announcementLink: getTextSetting('announcementLink'),
  announcementActive: truthy(getTextSetting('announcementActive'), false),
});
