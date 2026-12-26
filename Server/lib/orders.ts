import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { client, withTransaction } from '../data/DB';
import { getConfig } from './config';
import { AppliedCoupon, redeemCoupon, releaseCoupon, validateCoupon } from './coupons';
import { findGiftCard, restoreGiftCard, takeGiftCard } from './giftcards';
import { CheckoutError } from './errors';
import { notifyOrder } from './mailer';
import { emit } from './webhooks';
import { trackRisk, recordAttempt } from './risk';
import { computePricing, MIN_CARD_CHARGE_CENTS, Pricing, toCents } from './pricing';
import { shippingRuleFor, shippingServiceById } from './shipping';
import { resolveTaxRates } from './tax';
import { requireVerified } from './account';
import { round2 } from './sellers';
import { reserveStock, restoreStockForOrder } from './stock';
import { getStripe, PaymentIntent } from './stripeClient';
import { savedCardSession } from './savedCards';
import { chargeMinor, resolveCurrency } from './currency';
import { approveAffiliateConversion, cancelAffiliateConversion, recordAffiliateConversion } from './affiliates';
import { creditBalance, restoreOrderCredit, spendCredit } from './credits';
import { awardReferral } from './referrals';
import { awardLoyalty, loyaltyBalance, loyaltyLifetime, loyaltySettings, loyaltyTier, redeemLoyalty, restoreOrderLoyalty } from './loyalty';

type Db = Pool | PoolClient;

export interface CheckoutItem {
  productid: number;
  /** null/0 = the product has no colour options */
  colorid: number | null;
  /** null/0 = the product has no size options */
  sizeid: number | null;
  quantity: number;
}
export type PaymentMethod = 'cod' | 'card' | 'gift';
export type OrderStatus = 'Pending' | 'Confirmed' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled' | 'Failed' | 'Refunded';

const MAX_LINE_QUANTITY = 99;

export interface Quote {
  lines: (CheckoutItem & { title: string; tax_class?: string; unit_price: number; seller_id?: number | null; s_rate?: number | null; s_free?: number | null })[];
  pricing: Pricing;
  coupon?: AppliedCoupon;
  gift?: { cardid: number; code: string; amount: number };
  /** The delivery service the customer picked, with its ETA, when the country has services configured. */
  shippingService?: { serviceid: number; name: string; minDays: number; maxDays: number };
  loyalty?: { balance: number; pointsUsed: number; discount: number; tier: string };
  /** Set when the basket contains a pre-order. `pricing.due` is then the deposit, not the full total. */
  preorder?: { depositPercent: number; balanceDue: number; releaseDate: string | null };
  /** Where the sale is taxed (the delivery address), kept on the order for the record. */
  taxDestination?: { country: string | null; region: string | null };
}

// ---------------------------------------------------------------- quoting

export const loadCartItems = async (db: Db, userid: number): Promise<CheckoutItem[]> => {
  const { rows } = await db.query(
    `SELECT c.productid, c.colorid, c.sizeid, c.quantity FROM cartitems c
     JOIN products p ON p.productid = c.productid AND p.archived_at IS NULL
     WHERE c.userid = $1 ORDER BY c.cartitemid`, [userid]);
  if (rows.length === 0) throw new CheckoutError('EMPTY_CART', 'cart items not found');
  return rows;
};

/**
 * Prices a basket from the database (never from client-supplied amounts),
 * checks stock and applies a coupon. Used for the on-screen quote, the
 * PaymentIntent amount and the final order, so all three agree.
 */
export const quote = async (
  db: Db,
  p: { userid: number; items: CheckoutItem[]; couponCode?: string | null; giftCardCode?: string | null; method: PaymentMethod; shippingServiceId?: number | null },
): Promise<Quote> => {
  const lines: Quote['lines'] = [];
  const wanted = new Map<number, number>();
  const wantedSize = new Map<number, number>();
  const wantedColor = new Map<number, number>();
  const wantedCombo = new Map<string, number>();
  let preorderInfo: { percent: number; release: string | null } | null = null;
  for (const it of p.items) {
    if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > MAX_LINE_QUANTITY) throw new CheckoutError('PRODUCT_NOT_FOUND', 'Invalid quantity');
    const { rows } = await db.query(
      `SELECT p.title, p.tax_class, COALESCE((SELECT price FROM product_variants WHERE productid = p.productid AND colorid = $2 AND sizeid = $3), p.discount) AS unit_price,
              p.stock, p.track_inventory, p.allow_backorder, p.preorder_enabled, to_char(p.preorder_release_date,'YYYY-MM-DD') AS preorder_release_date, p.preorder_deposit_percent, p.price_on_request,
              p.seller_id, sl.shipping_rate AS s_rate, sl.free_shipping_over AS s_free,
              (SELECT COUNT(*) FROM productcolors WHERE productid = p.productid)::int AS ncolors,
              (SELECT COUNT(*) FROM productsizes  WHERE productid = p.productid)::int AS nsizes,
              EXISTS (SELECT 1 FROM productcolors WHERE productid = p.productid AND colorid = $2) AS color_ok,
              (SELECT instock FROM productsizes WHERE productid = p.productid AND sizeid = $3) AS instock,
              (SELECT stock FROM productsizes WHERE productid = p.productid AND sizeid = $3) AS size_stock,
              (SELECT stock FROM productcolors WHERE productid = p.productid AND colorid = $2) AS color_stock,
              (SELECT stock FROM product_variants WHERE productid = p.productid AND colorid = $2 AND sizeid = $3) AS combo_stock
       FROM products p LEFT JOIN sellers sl ON sl.seller_id = p.seller_id
       WHERE p.productid = $1 AND p.archived_at IS NULL AND p.online_store`, [it.productid, it.colorid ?? 0, it.sizeid ?? 0]);
    const r = rows[0];
    // A product with options needs a valid choice; one without must not be given a made-up one.
    if (!r || (r.ncolors > 0 ? !r.color_ok : !!it.colorid) || (r.nsizes > 0 ? r.instock === null : !!it.sizeid)) {
      throw new CheckoutError('PRODUCT_NOT_FOUND', 'Product not found');
    }
    if (r.price_on_request) throw new CheckoutError('INVALID', 'This product is priced on request. Ask the store for a quote instead.');
    // Pre-orders are sold before release; a pre-order is also a promise to oversell until stock arrives.
    if (r.preorder_enabled) {
      const pct = r.preorder_deposit_percent === null || r.preorder_deposit_percent === undefined ? 100 : Number(r.preorder_deposit_percent);
      const release = r.preorder_release_date ? String(r.preorder_release_date).slice(0, 10) : null;
      if (!preorderInfo) preorderInfo = { percent: pct, release };
      else preorderInfo = { percent: Math.max(preorderInfo.percent, pct), release: [preorderInfo.release, release].filter(Boolean).sort().pop() ?? null };
    }
    // "Continue selling when out of stock" (or not tracking quantity at all) means stock never blocks a sale.
    const mayOversell = r.allow_backorder === true || r.track_inventory === false || r.preorder_enabled === true;
    if (!mayOversell && r.nsizes > 0 && !r.instock) throw new CheckoutError('OUT_OF_STOCK', 'Selected size is out of stock', { productid: it.productid });
    wanted.set(it.productid, (wanted.get(it.productid) ?? 0) + it.quantity);
    if (!mayOversell && rows[0].stock < wanted.get(it.productid)!) {
      throw new CheckoutError('OUT_OF_STOCK', 'Insufficient stock', { productid: it.productid, available: rows[0].stock });
    }
    // Sizes and colours may carry their own count on top of the product's.
    if (!mayOversell && r.nsizes > 0 && r.size_stock !== null) {
      const want = (wantedSize.get(it.sizeid!) ?? 0) + it.quantity;
      wantedSize.set(it.sizeid!, want);
      if (r.size_stock < want) throw new CheckoutError('OUT_OF_STOCK', 'Selected size is out of stock', { productid: it.productid, available: r.size_stock });
    }
    if (!mayOversell && r.ncolors > 0 && r.color_stock !== null) {
      const want = (wantedColor.get(it.colorid!) ?? 0) + it.quantity;
      wantedColor.set(it.colorid!, want);
      if (r.color_stock < want) throw new CheckoutError('OUT_OF_STOCK', 'Selected colour is out of stock', { productid: it.productid, available: r.color_stock });
    }
    if (!mayOversell && r.combo_stock !== null && r.combo_stock !== undefined) {
      const key = `${it.colorid}:${it.sizeid}`;
      const want = (wantedCombo.get(key) ?? 0) + it.quantity;
      wantedCombo.set(key, want);
      if (r.combo_stock < want) throw new CheckoutError('OUT_OF_STOCK', 'That colour and size is out of stock', { productid: it.productid, available: r.combo_stock });
    }
    lines.push({ ...it, seller_id: r.seller_id, s_rate: r.s_rate === null ? null : Number(r.s_rate), s_free: r.s_free === null ? null : Number(r.s_free), colorid: r.ncolors > 0 ? it.colorid : null, sizeid: r.nsizes > 0 ? it.sizeid : null, title: rows[0].title, tax_class: r.tax_class, unit_price: Number(rows[0].unit_price) });
  }

  const subtotal = lines.reduce((s, l) => s + toCents(l.unit_price) * l.quantity, 0) / 100;
  const bySeller = new Map<number, number>();
  for (const l of lines) if (l.seller_id) bySeller.set(l.seller_id, (bySeller.get(l.seller_id) ?? 0) + (toCents(l.unit_price) * l.quantity) / 100);
  const coupon = p.couponCode ? await validateCoupon(db, p.userid, p.couponCode, subtotal, bySeller) : undefined;
  const card = p.giftCardCode ? await findGiftCard(db, p.giftCardCode) : undefined;
  if (p.method === 'gift' && !card) throw new CheckoutError('GIFT_CARD_INVALID', 'Enter a gift card to pay with');
  // Sellers with their own shipping fee ship (and charge) separately; everything else travels as one parcel at the store's rate.
  const own = new Map<number, { subtotal: number; override: { rate: number; freeOver: number } }>();
  let rest = 0;
  for (const l of lines) {
    const cost = toCents(l.unit_price) * l.quantity / 100;
    if (l.seller_id && l.s_rate !== null && l.s_rate !== undefined) {
      const g = own.get(l.seller_id) ?? { subtotal: 0, override: { rate: l.s_rate, freeOver: l.s_free ?? Infinity } };
      g.subtotal += cost; own.set(l.seller_id, g);
    } else rest += cost;
  }
  const parcels = own.size ? [...(rest > 0 ? [{ subtotal: rest }] : []), ...own.values()] : undefined;
  // A chosen delivery service replaces the country's single rule, but is still re-resolved server-side for this
  // customer's address: a client can never name a service that does not serve the destination.
  let shippingService: Quote['shippingService'] | undefined;
  let shippingRule = await shippingRuleFor(db, p.userid);
  // The address decides both shipping and tax, so it is read once.
  const addrRow = (await db.query(
    `SELECT country, state FROM addresses WHERE userid = $1 AND is_default = true AND deleted_at IS NULL LIMIT 1`, [p.userid])).rows[0];
  const taxDestination = { country: addrRow?.country ?? null, region: addrRow?.state ?? null };
  if (p.shippingServiceId) {
    const svc = await shippingServiceById(db, p.shippingServiceId, taxDestination.country ?? '');
    if (!svc) throw new CheckoutError('SHIPPING_UNAVAILABLE', 'That delivery option is no longer available. Choose another.');
    shippingService = { serviceid: svc.serviceid, name: svc.name, minDays: svc.minDays, maxDays: svc.maxDays };
    shippingRule = { rate: svc.rate, freeOver: svc.freeOver ?? Infinity };
  }
  const giftBalance = card?.balance;
  const storeCredit = await creditBalance(db, p.userid);
  const loyaltyCfg = await loyaltySettings(db);
  const pointsBalance = await loyaltyBalance(db, p.userid);
  const lifetimePoints = await loyaltyLifetime(db, p.userid);
  const cfg = getConfig();
  const goodsAfterCoupon = Math.max(0, subtotal - (coupon?.discount ?? 0));
  // Leave a little to collect, so points can never make a cash/card order impossible to pay.
  const pointsCap = Math.max(0, goodsAfterCoupon - (p.method === 'cod' ? 1 : MIN_CARD_CHARGE_CENTS / 100));
  let pointsUsed = pointsBalance >= loyaltyCfg.min_redeem && loyaltyCfg.point_value > 0
    ? Math.min(pointsBalance, Math.floor(pointsCap / loyaltyCfg.point_value)) : 0;
  // Never redeem a sliver below the configured minimum: redeem nothing instead.
  if (pointsUsed < loyaltyCfg.min_redeem) pointsUsed = 0;
  const pointsDiscount = round2(pointsUsed * loyaltyCfg.point_value);
  // A customer flagged exempt on their account pays no tax at all.
  const customerExempt = (await db.query(`SELECT tax_exempt FROM users WHERE userid = $1`, [p.userid])).rows[0]?.tax_exempt === true;
  const taxRates = await resolveTaxRates(db, { ...taxDestination, exempt: customerExempt });
  const pricing = computePricing({
    parcels, subtotal, discount: coupon?.discount, taxLines: taxLinesOf(lines), freeShipping: coupon?.freeShipping, cod: p.method === 'cod',
    shippingRule, giftBalance, giftOnly: p.method === 'gift', creditBalance: storeCredit, creditMaxPercent: cfg.storeCreditMaxPercent, pointsDiscount,
    taxRates,
  });
  const loyalty = pointsUsed > 0
    ? { balance: pointsBalance, pointsUsed, discount: pricing.pointsDiscount, tier: loyaltyTier(lifetimePoints, loyaltyCfg).name }
    : undefined;
  if (p.method === 'gift' && pricing.due > 0) {
    throw new CheckoutError('GIFT_CARD_INVALID', 'Your gift card balance does not cover the whole order. Choose how to pay the rest.');
  }
  // A pre-order may take a deposit now and the rest on release. Card only: a deposit cannot be collected on delivery.
  let preorder: Quote['preorder'];
  if (preorderInfo) {
    if (preorderInfo.percent < 100) {
      if (preorderInfo.percent < 1) throw new CheckoutError('INVALID', 'This pre-order has no deposit set.');
      if (p.method !== 'card') throw new CheckoutError('INVALID', 'A pre-order deposit must be paid by card. Choose card to continue.');
      if (p.giftCardCode) throw new CheckoutError('GIFT_CARD_INVALID', 'Gift cards cannot be used for a pre-order deposit.');
      const deposit = round2(pricing.total * preorderInfo.percent / 100);
      const balanceDue = round2(pricing.total - deposit);
      pricing.due = deposit;
      pricing.giftCard = 0;
      pricing.storeCredit = 0;
      preorder = { depositPercent: preorderInfo.percent, balanceDue, releaseDate: preorderInfo.release };
    } else {
      preorder = { depositPercent: 100, balanceDue: 0, releaseDate: preorderInfo.release };
    }
  }
  return { lines, pricing, coupon, loyalty, gift: card && pricing.giftCard > 0 ? { cardid: card.cardid, code: card.code, amount: pricing.giftCard } : undefined, shippingService, preorder, taxDestination };
};

const taxLinesOf = (lines: Quote['lines']) => {
  const by = new Map<string, number>();
  for (const l of lines) by.set(l.tax_class ?? 'standard', (by.get(l.tax_class ?? 'standard') ?? 0) + toCents(l.unit_price) * l.quantity / 100);
  return [...by].map(([taxClass, subtotal]) => ({ taxClass: taxClass as 'standard' | 'reduced' | 'zero' | 'exempt', subtotal }));
};

// --------------------------------------------------------------- creation

const estimatedDelivery = () => {
  const d = new Date();
  d.setDate(d.getDate() + getConfig().deliveryDays);
  return d;
};

export interface CreateOrderParams {
  userid: number;
  items: CheckoutItem[];
  couponCode?: string | null;
  giftCardCode?: string | null;
  method: PaymentMethod;
  /** Stripe PaymentIntent id for card orders. */
  gatewayId?: string;
  /** Card payment already captured. COD is never paid at creation. */
  paid?: boolean;
  /** What the customer was actually charged by card (cents). The order must leave exactly this still due. */
  expectDueCents?: number;
  clearCart?: boolean;
  /** Currency the customer chose to see and pay in (blank = the store's own). Card orders carry the rate fixed when they paid. */
  currency?: string | null;
  fx?: { code: string; rate: number; decimals: 0 | 2; chargeMinor: number };
  /** Delivery service the customer chose (re-checked against their address when the order is priced). */
  shippingServiceId?: number | null;
  /** Referral code captured from an affiliate link. */
  affiliateCode?: string | null;
}

/** Creates the order, shipping, payment and items atomically, reserving stock and consuming the coupon. */
export const createOrder = async (conn: PoolClient, p: CreateOrderParams): Promise<{ orderid: number; pricing: Pricing }> => {
  await requireVerified(conn, p.userid);
  const addr = await conn.query(`SELECT addressid FROM addresses WHERE userid = $1 AND is_default = true AND deleted_at IS NULL LIMIT 1`, [p.userid]);
  if (!addr.rows[0]) throw new CheckoutError('ADDRESS_MISSING', 'Address not found');
  const addressid = addr.rows[0].addressid;

  const q = await quote(conn, p);
  if (p.method === 'cod' && q.pricing.total > 0 && q.pricing.due <= 0) {
    throw new CheckoutError('GIFT_CARD_INVALID', 'Your gift card covers the whole order, so pay with the gift card instead of cash on delivery.');
  }
  if (p.expectDueCents !== undefined && toCents(q.pricing.due) !== p.expectDueCents) {
    // Price, coupon, address or shipping rules changed between paying and ordering.
    // Never record an order at a price the customer didn't pay.
    throw new CheckoutError('PRICE_CHANGED', 'Prices changed while you were paying');
  }
  // The currency the customer pays in, and what that comes to. Saved with the payment: refunds are worked out from it.
  const cur = p.fx ?? await resolveCurrency(p.currency);
  const dueCents = toCents(q.pricing.due);
  const chargedMinor = p.fx?.chargeMinor ?? chargeMinor(dueCents, cur);
  const stockTaken = await reserveStock(conn, q.lines);
  if (q.coupon) await redeemCoupon(conn, p.userid, q.coupon.couponid);
  if (q.gift) await takeGiftCard(conn, q.gift.cardid, q.gift.amount);

  const contact = (await conn.query(`SELECT guest_contact_email FROM users WHERE userid = $1`, [p.userid])).rows[0]?.guest_contact_email ?? null;
  const order = await conn.query(
    `INSERT INTO orders (userid, totalamount, orderstatus, order_code, subtotal, discount_amount, tax_amount, coupon_code, contact_email, gift_card_id, gift_card_amount,
                        is_preorder, balance_due, preorder_release_date, credit_amount, points_used, points_discount,
                        tax_breakdown, tax_country, tax_region)
     VALUES ($1, $2, 'Confirmed', 'IN', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING orderid`,
    [p.userid, q.pricing.total, q.pricing.subtotal, q.pricing.discount, q.pricing.tax, q.coupon?.code ?? null, contact, q.gift?.cardid ?? null, q.gift?.amount ?? 0,
      !!q.preorder, q.preorder?.balanceDue ?? 0, q.preorder?.releaseDate ?? null, q.pricing.storeCredit,
      q.loyalty?.pointsUsed ?? 0, q.pricing.pointsDiscount,
      q.pricing.taxBreakdown.length ? JSON.stringify(q.pricing.taxBreakdown) : null,
      q.taxDestination?.country ? q.taxDestination.country.toUpperCase().slice(0, 2) : null,
      q.taxDestination?.region ?? null]);
  const orderid: number = order.rows[0].orderid;
  await spendCredit(conn, p.userid, q.pricing.storeCredit, orderid);
  await redeemLoyalty(conn, p.userid, q.loyalty?.pointsUsed ?? 0, orderid);
  // The checkout is no longer abandoned.
  await conn.query(`UPDATE abandoned_checkouts SET status = 'recovered', recovered_at = now() WHERE userid = $1 AND status = 'open'`, [p.userid]);

  // The chosen service's name and promised window are recorded on the shipment.
  const eta = q.shippingService ? (() => { const d = new Date(); d.setDate(d.getDate() + q.shippingService.maxDays); return d; })() : estimatedDelivery();
  const shipping = await conn.query(
    `INSERT INTO shipping (orderid, addressid, shippingmethod, shippingcost, trackingnumber, deliveredat)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING shippingid`,
    [orderid, addressid, q.shippingService?.name ?? 'Standard', q.pricing.shipping, `IN-${orderid}`, eta]);
  const payment = await conn.query(
    `INSERT INTO payments (orderid, paymentmethod, paymentstatus, amount, transactionid, billingaddress, paymentgateway_id, currency, fx_rate, charge_minor)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING paymentid`,
    [orderid, p.method === 'card' ? 'Card' : p.method === 'gift' ? 'Gift Card' : 'Payment on Delivery', p.paid || p.method === 'gift' ? 'Confirmed' : 'Pending',
      q.pricing.due, `TS-${randomUUID()}`, addressid, p.gatewayId ?? null, cur.code, cur.rate, chargedMinor]);

  const sellerBase = q.coupon?.sellerId ? q.lines.filter(x => x.seller_id === q.coupon?.sellerId).reduce((n, x) => n + x.unit_price * x.quantity, 0) : 1;
  const consignmentItems = new Map<number | null, number[]>();
  for (let lineIndex = 0; lineIndex < q.lines.length; lineIndex++) {
    const l = q.lines[lineIndex];
    // Items from a seller with an account are fulfilled and paid out by that seller; the rate is frozen on the item.
    // Cost is frozen on the item so a later price change never rewrites this order's profit.
    const meta = (await conn.query(
      `SELECT p.cost_price, s.seller_id, s.commission_percent, vp.commission_percent AS plan_commission
       FROM products p
       LEFT JOIN sellers s ON s.seller_id = p.seller_id AND s.userid IS NOT NULL
       LEFT JOIN seller_subscriptions ss ON ss.seller_id = s.seller_id AND ss.status IN ('trial','active','past_due')
       LEFT JOIN vendor_plans vp ON vp.planid = ss.planid AND vp.active
       WHERE p.productid = $1`, [l.productid])).rows[0];
    // A seller's own override wins, then their plan, then the store default.
    const pct = meta?.seller_id ? Number(meta.commission_percent ?? meta.plan_commission ?? getConfig().commissionPercent) : null;
    // A seller's own coupon comes off what they earn (the commission is taken on the reduced amount).
    const kept = q.coupon?.sellerId && meta?.seller_id === q.coupon.sellerId ? 1 - q.coupon.discount / sellerBase : 1;
    const earning = meta?.seller_id ? round2(l.unit_price * l.quantity * kept * (1 - (pct as number) / 100)) : 0;
    const inserted = await conn.query(
      `INSERT INTO orderitems (orderid, productid, quantity, shippingid, paymentid, colorid, sizeid, unit_price, seller_id, commission_percent, seller_earning, cost_price, stock_taken)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb) RETURNING orderitemid`,
      [orderid, l.productid, l.quantity, shipping.rows[0].shippingid, payment.rows[0].paymentid, l.colorid, l.sizeid, l.unit_price, meta?.seller_id ?? null, pct, earning, meta?.cost_price ?? null, JSON.stringify(stockTaken[lineIndex] ?? { product: 0 })]);
    const key = meta?.seller_id ?? null;
    consignmentItems.set(key, [...(consignmentItems.get(key) ?? []), inserted.rows[0].orderitemid]);
  }
  // One parcel per seller (or the store). They can be tracked and labelled separately.
  for (const [sellerID, ids] of consignmentItems) {
    const c = await conn.query(`INSERT INTO consignments (orderid, seller_id, status) VALUES ($1,$2,'pending') RETURNING consignmentid`, [orderid, sellerID]);
    await conn.query(`INSERT INTO consignment_items (consignmentid, orderitemid) SELECT $1, UNNEST($2::int[])`, [c.rows[0].consignmentid, ids]);
  }
  await conn.query(`INSERT INTO order_status_history (orderid, status, note) VALUES ($1, 'Confirmed', 'Order placed')`, [orderid]);
  const conversion = await recordAffiliateConversion(conn, {
    orderid, userid: p.userid, code: p.affiliateCode, goodsTotal: q.pricing.subtotal - q.pricing.discount,
  });
  // A paid order (card or gift card) is payable to the affiliate straight away; cash on delivery waits for delivery.
  if (p.paid || p.method === 'gift') {
    if (conversion) await approveAffiliateConversion(orderid, conn);
    await awardReferral(conn, orderid);
    await awardLoyalty(conn, orderid);
  }
  if (p.clearCart) await conn.query(`DELETE FROM cartitems WHERE userid = $1`, [p.userid]);
  return { orderid, pricing: q.pricing };
};

/** Cash-on-delivery checkout. */
/**
 * Marks a pre-order's outstanding balance as paid. Idempotent and amount-checked, so a repeated webhook or a
 * stale browser callback can never book the balance twice.
 */
export const settlePreorderBalance = async (intent: { id: string; amount: number; metadata?: Record<string, string> | null }): Promise<boolean> => {
  const orderid = Number(intent.metadata?.orderid);
  if (!Number.isInteger(orderid) || orderid < 1 || intent.metadata?.purpose !== 'balance') return false;
  const amount = round2(intent.amount / 100);
  let closed = false;
  let settled = false;
  await withTransaction(async conn => {
    const o = (await conn.query(
      `SELECT userid, balance_due, balance_paid_at, is_preorder, orderstatus FROM orders WHERE orderid = $1 FOR UPDATE`, [orderid])).rows[0];
    if (!o || !o.is_preorder || o.balance_paid_at) return;
    if (toCents(Number(o.balance_due)) !== intent.amount) {
      console.error(`pre-order balance ${intent.id} does not match order ${orderid} balance`);
      return;
    }
    if (['Cancelled', 'Failed', 'Refunded'].includes(o.orderstatus)) { closed = true; return; }
    const r = await conn.query(
      `UPDATE orders SET balance_due = 0, balance_paid_at = now(), balance_payment_intent = $2, balance_paid_amount = $3
       WHERE orderid = $1 AND balance_paid_at IS NULL`, [orderid, intent.id, amount]);
    if (!r.rowCount) return;
    // A pre-order deposit was captured at checkout, so the balance confirms the payment that was Pending.
    await conn.query(`UPDATE payments SET paymentstatus = 'Confirmed' WHERE orderid = $1 AND paymentstatus = 'Pending'`, [orderid]);
    await conn.query(`INSERT INTO order_status_history (orderid, status, note, internal) SELECT orderid, orderstatus, 'Pre-order balance paid', false FROM orders WHERE orderid = $1`, [orderid]);
    settled = true;
  });
  if (closed) {
    // The order closed while the customer was paying. Hand the money back rather than keep it for nothing.
    try {
      await getStripe().refunds.create({ payment_intent: intent.id }, { idempotencyKey: `preorder-balance-refund-${intent.id}` });
    } catch (err) {
      console.error(`CRITICAL: could not refund pre-order balance ${intent.id} for closed order ${orderid}`, err);
      throw err;
    }
    return false;
  }
  return settled;
};

export const placeCodOrder = async (p: Omit<CreateOrderParams, 'method' | 'gatewayId' | 'paid'> & { method?: 'cod' | 'gift' }): Promise<{ orderid: number }> => {
  const { orderid, pricing } = await withTransaction(conn => createOrder(conn, { ...p, method: p.method ?? 'cod' }));
  notifyOrder('order_confirmation', orderid);
  // Integrations are told after the order is committed, never inside the transaction.
  emit('order.created', { orderid, total: pricing.total, status: 'Confirmed' });
  // Scored after the order exists, never inside the transaction: a risk rule must not
  // be able to fail a checkout.
  trackRisk(client, orderid);
  return { orderid };
};

// ------------------------------------------------------ card / PaymentIntent

export interface CheckoutSession {
  userid: number;
  items: CheckoutItem[];
  couponCode?: string | null;
  giftCardCode?: string | null;
  source: 'product' | 'cart';
  shippingServiceId?: number | null;
  affiliateCode?: string | null;
}

/**
 * Prices the basket server-side, creates the PaymentIntent for exactly that
 * amount and stores the snapshot the order will later be built from.
 */
export const createCardIntent = async (s: CheckoutSession & { currency?: string | null }): Promise<{ clientSecret: string | null; customerSessionClientSecret: string | null; pricing: Pricing; charge: { currency: string; amount: number; decimals: 0 | 2 } }> => {
  await requireVerified(client, s.userid);
  const q = await quote(client, { ...s, method: 'card' });
  if (q.pricing.due <= 0) throw new CheckoutError('GIFT_CARD_INVALID', 'Your gift card covers the whole order, so no card payment is needed.');
  const saved = await savedCardSession(s.userid);
  // Charged in the customer's currency when they chose one: the base amount times the (marked-up) rate, in that currency's smallest unit.
  const cur = await resolveCurrency(s.currency);
  const charge = chargeMinor(toCents(q.pricing.due), cur);
  const intent = await getStripe().paymentIntents.create({
    amount: charge,
    ...(saved ? { customer: saved.customer } : {}),
    currency: cur.code.toLowerCase(),
    automatic_payment_methods: { enabled: true },
    metadata: { userID: String(s.userid), source: s.source, couponCode: q.coupon?.code ?? '', giftCard: q.gift ? 'yes' : '', baseDue: String(q.pricing.due), fxRate: String(cur.rate) },
  });
  await client.query(
    `INSERT INTO checkout_sessions (intent_id, userid, items, coupon_code, pricing, source, gift_code, currency, fx_rate, charge_minor, shipping_service_id, affiliate_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [intent.id, s.userid, JSON.stringify(s.items), q.coupon?.code ?? null, JSON.stringify(q.pricing), s.source, q.gift?.code ?? null, cur.code, cur.rate, charge, s.shippingServiceId ?? null, s.affiliateCode ?? null]);
  // Reaching payment is the signal that a checkout was started. One open row per customer is updated in place;
  // placing the order (or an admin dismissing it) closes it.
  try {
    const updated = await client.query(
      `UPDATE abandoned_checkouts SET subtotal = $2, items = $3::jsonb,
              email = COALESCE((SELECT email FROM users WHERE userid = $1), email), last_activity = now()
       WHERE userid = $1 AND status = 'open'`,
      [s.userid, q.pricing.subtotal, JSON.stringify(s.items)]);
    if (!updated.rowCount) {
      await client.query(
        `INSERT INTO abandoned_checkouts (userid, email, subtotal, items, status, last_activity)
         SELECT $1, u.email, $2, $3::jsonb, 'open', now() FROM users u WHERE u.userid = $1
         ON CONFLICT DO NOTHING`,
        [s.userid, q.pricing.subtotal, JSON.stringify(s.items)]);
    }
  } catch (err) { console.error('could not record abandoned checkout', err); }
  return { clientSecret: intent.client_secret, customerSessionClientSecret: saved?.customerSessionClientSecret ?? null, pricing: q.pricing, charge: { currency: cur.code, amount: charge, decimals: cur.decimals } };
};

const refundIntentQuietly = async (intentId: string): Promise<boolean> => {
  try {
    await getStripe().refunds.create({ payment_intent: intentId }, { idempotencyKey: `auto-refund-${intentId}` });
    return true;
  } catch (err) {
    console.error(`CRITICAL: could not auto-refund ${intentId}; refund manually`, err);
    return false;
  }
};

/**
 * Turns a PaymentIntent into an order exactly once. Called from both the
 * browser's post-payment callback and the Stripe webhook, in either order:
 * an advisory lock plus the unique index on paymentgateway_id make the
 * second caller a no-op that just returns the existing order.
 *
 * If the customer paid but the goods can no longer be supplied (stock sold
 * out in the meantime), the payment is refunded rather than left dangling.
 */
export const fulfillIntent = async (
  intent: PaymentIntent,
  opts: { expectUserid?: number } = {},
): Promise<{ orderid: number; created: boolean }> => {
  const paid = intent.status === 'succeeded';
  if (!paid && intent.status !== 'processing') {
    throw new CheckoutError('PAYMENT_NOT_VERIFIED', `Payment is ${intent.status}`);
  }

  let result: { orderid: number; created: boolean };
  let deadOrder = false;
  let alreadyRefunded = false;
  try {
    result = await withTransaction(async conn => {
      await conn.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [intent.id]);

      // Locked so a cancellation cannot slip between the read and the status write.
      const existing = await conn.query(
        `SELECT orderid, paymentstatus FROM payments WHERE paymentgateway_id = $1 FOR UPDATE`, [intent.id]);
      if (existing.rows[0]) {
        const { orderid, paymentstatus } = existing.rows[0];
        if (paid && paymentstatus === 'Pending') {
          await conn.query(`UPDATE payments SET paymentstatus = 'Confirmed' WHERE paymentgateway_id = $1 AND paymentstatus = 'Pending'`, [intent.id]);
        } else if (paid && (paymentstatus === 'Cancelled' || paymentstatus === 'Failed')) {
          // Money arrived for an order that was already cancelled/failed: hand it back.
          // The status is only flipped after the refund actually succeeds, so a failed refund is retried.
          deadOrder = true;
        } else if (paid && paymentstatus === 'Refunded') {
          alreadyRefunded = true;
        }
        return { orderid, created: false };
      }

      const snap = (await conn.query(`SELECT * FROM checkout_sessions WHERE intent_id = $1`, [intent.id])).rows[0];
      if (!snap) throw new CheckoutError('NOT_FOUND', 'Unknown checkout session');
      if (opts.expectUserid !== undefined && Number(opts.expectUserid) !== snap.userid) {
        throw new CheckoutError('FORBIDDEN', 'Payment belongs to another user');
      }
      // What was charged must be exactly what we asked for, in the currency we asked for.
      const baseDueCents = toCents(snap.pricing.due ?? snap.pricing.total);
      const askedMinor = snap.charge_minor !== null && snap.charge_minor !== undefined ? Number(snap.charge_minor) : baseDueCents;
      if (intent.amount !== askedMinor || (snap.currency && String(intent.currency).toUpperCase() !== String(snap.currency).trim().toUpperCase())) {
        throw new CheckoutError('PAYMENT_NOT_VERIFIED', 'Paid amount does not match the order total');
      }
      const { orderid } = await createOrder(conn, {
        userid: snap.userid, items: snap.items, couponCode: snap.coupon_code, giftCardCode: snap.gift_code,
        method: 'card', gatewayId: intent.id, paid, clearCart: snap.source === 'cart', expectDueCents: baseDueCents,
        shippingServiceId: snap.shipping_service_id ?? null, affiliateCode: snap.affiliate_code ?? null,
        ...(snap.currency ? { fx: { code: String(snap.currency).trim(), rate: Number(snap.fx_rate), decimals: (String(snap.currency).trim() === 'JPY' ? 0 : 2) as 0 | 2, chargeMinor: askedMinor } } : {}),
      });
      return { orderid, created: true };
    });
  } catch (err) {
    const unsellable = err instanceof CheckoutError && ['OUT_OF_STOCK', 'PRODUCT_NOT_FOUND', 'COUPON_INVALID', 'ADDRESS_MISSING', 'PRICE_CHANGED', 'GIFT_CARD_INVALID'].includes(err.code);
    if (paid && unsellable) {
      const refunded = await refundIntentQuietly(intent.id);
      throw new CheckoutError(
        err.code as 'OUT_OF_STOCK',
        refunded ? `${err.message}. Your payment has been refunded.` : `${err.message}. We could not complete the refund automatically; our team will follow up.`,
        { ...(err.details as object), refunded },
      );
    }
    throw err;
  }
  if (deadOrder) {
    const refunded = await refundIntentQuietly(intent.id);
    if (refunded) {
      await client.query(
        `UPDATE payments SET paymentstatus = 'Refunded', refunded_amount = amount WHERE paymentgateway_id = $1 AND paymentstatus IN ('Cancelled', 'Failed')`,
        [intent.id]);
      throw new CheckoutError('INVALID_STATE', 'This order was cancelled; your payment has been refunded.', { refunded: true });
    }
    // Not acknowledged: Stripe will retry, and the idempotency key stops a double refund.
    throw new CheckoutError('INVALID_STATE', `This order was cancelled, but the refund for ${intent.id} could not be completed.`, { refunded: false });
  }
  if (alreadyRefunded) {
    throw new CheckoutError('INVALID_STATE', 'This order was cancelled; your payment has been refunded.', { refunded: true });
  }
  if (result.created) {
    notifyOrder('order_confirmation', result.orderid);
    emit('order.created', { orderid: result.orderid, status: 'Confirmed' });
    emit('order.paid', { orderid: result.orderid });
    trackRisk(client, result.orderid);
    void recordAttempt({ userid: opts.expectUserid ?? null, amount: 0, outcome: 'succeeded' });
  }
  return result;
};

/** Payment failed or the intent was cancelled: fail the order (if any) and give back stock and coupon. */
export const failIntent = async (intentId: string): Promise<{ orderid: number | null }> => {
  const out = await withTransaction(async conn => {
    await conn.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [intentId]);
    const p = (await conn.query(
      `SELECT p.orderid, p.paymentstatus, o.orderstatus, o.coupon_code, o.userid
       FROM payments p JOIN orders o ON o.orderid = p.orderid WHERE p.paymentgateway_id = $1`, [intentId])).rows[0];
    if (!p) return { orderid: null, changed: false };
    // Never downgrade an order that was already paid or has moved on.
    if (p.paymentstatus !== 'Pending' || !['Confirmed', 'Pending'].includes(p.orderstatus)) {
      return { orderid: p.orderid as number, changed: false };
    }
    await conn.query(`UPDATE payments SET paymentstatus = 'Failed' WHERE paymentgateway_id = $1`, [intentId]);
    await conn.query(`UPDATE orders SET orderstatus = 'Failed' WHERE orderid = $1`, [p.orderid]);
    // Restore the live lines first: restoring excludes lines already cancelled and restocked by a seller.
    await restoreStockForOrder(conn, p.orderid);
    await conn.query(`UPDATE orderitems SET fulfilment_status = 'Cancelled' WHERE orderid = $1`, [p.orderid]);
    await conn.query(`INSERT INTO order_status_history (orderid, status, note) VALUES ($1, 'Failed', 'Payment failed')`, [p.orderid]);
    if (p.coupon_code) await releaseCoupon(conn, p.userid, p.coupon_code);
    await restoreGiftCard(conn, p.orderid);
    await restoreOrderCredit(conn, p.orderid);
    await restoreOrderLoyalty(conn, p.orderid);
    await cancelAffiliateConversion(p.orderid, conn);
    return { orderid: p.orderid as number, changed: true };
  });
  if (out.changed && out.orderid) notifyOrder('payment_failed', out.orderid);
  return { orderid: out.orderid };
};

// -------------------------------------------------------------- lifecycle

/** Allowed manual transitions. Cancelled/Failed/Refunded are terminal. */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Processing', 'Shipped', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
  Failed: [],
  Refunded: [],
};

const lockOrder = async (conn: PoolClient, orderid: number) => {
  const r = await conn.query(
    `SELECT o.orderid, o.userid, o.orderstatus, o.coupon_code, o.totalamount, o.gift_card_id, o.gift_card_amount,
            o.balance_paid_amount, o.balance_refunded_amount, o.balance_payment_intent,
            p.paymentid, p.paymentmethod, p.paymentstatus, p.paymentgateway_id, p.amount AS paid_amount, p.refunded_amount,
            p.charge_minor, p.refunded_charge_minor, p.currency, p.fx_rate
     FROM orders o JOIN payments p ON p.orderid = o.orderid
     WHERE o.orderid = $1 FOR UPDATE OF o, p`, [orderid]);
  if (!r.rows[0]) throw new CheckoutError('NOT_FOUND', 'Order not found');
  return r.rows[0];
};

const record = (conn: PoolClient, orderid: number, status: string, note?: string, by?: number) =>
  conn.query(`INSERT INTO order_status_history (orderid, status, note, changed_by) VALUES ($1,$2,$3,$4)`, [orderid, status, note ?? null, by ?? null]);

/**
 * Keeps the order in step with its delivery: a rider picking the parcel up ships the order, and handing it over delivers it.
 * Orders that are already past the target (or no longer open) are left alone; a cancelled order cannot be delivered.
 */
export const syncOrderWithDelivery = async (orderid: number, delivery: 'picked_up' | 'delivered', by?: number): Promise<void> => {
  const o = (await client.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0];
  if (!o) return;
  const status = o.orderstatus as OrderStatus;
  if (delivery === 'picked_up') {
    if (status === 'Confirmed' || status === 'Processing') await advanceOrder(orderid, 'Shipped', { by, note: 'Picked up by rider' });
    return;
  }
  if (status === 'Confirmed' || status === 'Processing') await advanceOrder(orderid, 'Shipped', { by, note: 'Picked up by rider' });
  const now = (await client.query(`SELECT orderstatus FROM orders WHERE orderid = $1`, [orderid])).rows[0].orderstatus as OrderStatus;
  if (now === 'Shipped') await advanceOrder(orderid, 'Delivered', { by, note: 'Delivered by rider' });
  else if (now !== 'Delivered') throw new CheckoutError('INVALID_STATE', `This order is ${now} and cannot be marked delivered.`);
};

/** Admin-driven forward progress (Processing, Shipped, Delivered, ...). Cancellation goes through cancelOrder. */
export const advanceOrder = async (
  orderid: number,
  to: OrderStatus,
  opts: { by?: number; note?: string; trackingnumber?: string; carrier?: string } = {},
): Promise<void> => {
  if (to === 'Cancelled') return cancelOrder(orderid, { by: opts.by, note: opts.note });
  await withTransaction(async conn => {
    const o = await lockOrder(conn, orderid);
    if (!TRANSITIONS[o.orderstatus as OrderStatus]?.includes(to)) {
      throw new CheckoutError('INVALID_STATE', `Cannot move an order from ${o.orderstatus} to ${to}`);
    }
    if (to === 'Shipped') {
      await conn.query(`UPDATE orderitems SET fulfilment_status = 'Shipped', shipped_at = now() WHERE orderid = $1 AND fulfilment_status = 'Pending'`, [orderid]);
      await conn.query(
        `UPDATE shipping SET shippedat = CURRENT_TIMESTAMP, trackingnumber = COALESCE($2, trackingnumber), carrier = COALESCE($3, carrier) WHERE orderid = $1`,
        [orderid, opts.trackingnumber ?? null, opts.carrier ?? null]);
    }
    if (to === 'Delivered') {
      await conn.query(`UPDATE orderitems SET fulfilment_status = 'Delivered', shipped_at = COALESCE(shipped_at, now()), delivered_at = COALESCE(delivered_at, now()) WHERE orderid = $1 AND fulfilment_status IN ('Pending','Shipped')`, [orderid]);
      await conn.query(`UPDATE orders SET delivered_at = CURRENT_TIMESTAMP WHERE orderid = $1`, [orderid]);
      // Cash on delivery is collected on the doorstep.
      await conn.query(`UPDATE payments SET paymentstatus = 'Confirmed' WHERE orderid = $1 AND paymentmethod = 'Payment on Delivery' AND paymentstatus = 'Pending'`, [orderid]);
    }
    await conn.query(`UPDATE orders SET orderstatus = $2 WHERE orderid = $1`, [orderid, to]);
    await record(conn, orderid, to, opts.note, opts.by);
    if (to === 'Delivered') {
      await approveAffiliateConversion(orderid, conn);
      await awardReferral(conn, orderid);
      await awardLoyalty(conn, orderid);
    }
  });
  if (to === 'Shipped') notifyOrder('order_shipped', orderid);
  if (to === 'Delivered') notifyOrder('order_delivered', orderid);
};

export interface CardPaymentRow {
  orderid: number; paymentgateway_id: string | null; paid_amount: number | string; refunded_amount: number | string;
  charge_minor?: number | string | null; refunded_charge_minor?: number | string | null;
  balance_paid_amount?: number | string | null; balance_refunded_amount?: number | string | null; balance_payment_intent?: string | null;
}

/** How much to refund at Stripe, in the currency the customer paid in, for `wantBaseCents` of the store-currency amount. */
export const refundMinorFor = (o: CardPaymentRow, wantBaseCents: number): number => {
  if (o.charge_minor === null || o.charge_minor === undefined) return wantBaseCents; // paid before currencies existed: same units
  const charged = Number(o.charge_minor);
  const left = charged - Number(o.refunded_charge_minor ?? 0);
  const paidBase = toCents(o.paid_amount);
  const remainingBase = paidBase - toCents(o.refunded_amount);
  // Refunding everything that is left refunds exactly what is left of the charge, so rounding never strands a cent.
  if (wantBaseCents >= remainingBase) return left;
  return Math.max(0, Math.min(left, Math.round((wantBaseCents * charged) / paidBase)));
};

/** Refunds a card payment at Stripe in the currency it was charged in, and remembers how much of the charge is gone. */
export const refundCardPayment = async (conn: PoolClient, o: CardPaymentRow, wantBaseCents: number): Promise<void> => {
  if (!o.paymentgateway_id) return;
  const minor = refundMinorFor(o, wantBaseCents);
  if (minor <= 0) return;
  await getStripe().refunds.create(
    { payment_intent: o.paymentgateway_id, amount: minor },
    { idempotencyKey: `card-refund-${o.orderid}-${Number(o.refunded_charge_minor ?? 0)}-${minor}` },
  );
  await conn.query(`UPDATE payments SET refunded_charge_minor = refunded_charge_minor + $2 WHERE orderid = $1`, [o.orderid, minor]);
};

const totalPaidCents = (o: CardPaymentRow): number => toCents(o.paid_amount) + toCents(o.balance_paid_amount ?? 0);

/**
 * Refunds `wantBaseCents` of a captured order: first from a pre-order balance charge (if one was paid),
 * then from the original PaymentIntent. The pre-order balance is charged in the store's own currency.
 */
const refundOrderPayment = async (conn: PoolClient, o: CardPaymentRow, wantBaseCents: number): Promise<void> => {
  let left = wantBaseCents;
  const balancePaid = toCents(o.balance_paid_amount ?? 0);
  const balanceRefunded = toCents(o.balance_refunded_amount ?? 0);
  const balanceAvailable = Math.max(0, balancePaid - balanceRefunded);
  if (left > 0 && balanceAvailable > 0) {
    const take = Math.min(left, balanceAvailable);
    if (o.balance_payment_intent) {
      await getStripe().refunds.create(
        { payment_intent: o.balance_payment_intent, amount: take },
        { idempotencyKey: `order-refund-${o.orderid}-balance-${balanceRefunded + take}` },
      );
    }
    await conn.query(`UPDATE orders SET balance_refunded_amount = balance_refunded_amount + $2 WHERE orderid = $1`, [o.orderid, take / 100]);
    left -= take;
  }
  if (left > 0) {
    const mainRefunded = Math.max(0, toCents(o.refunded_amount) - balanceRefunded);
    const mainAvailable = Math.max(0, toCents(o.paid_amount) - mainRefunded);
    const mainWant = Math.min(left, mainAvailable);
    if (mainWant > 0) {
      // refundMinorFor works on the main payment's own base amount.
      await refundCardPayment(conn, { ...o, refunded_amount: mainRefunded / 100, refunded_charge_minor: o.refunded_charge_minor }, mainWant);
    }
  }
};

/** Cancels an order that has not shipped: restocks, releases the coupon and refunds a captured card payment. */
export const cancelOrder = async (
  orderid: number,
  opts: { by?: number; note?: string; requireUserid?: number } = {},
): Promise<void> => {
  let refunded = 0;
  await withTransaction(async conn => {
    const o = await lockOrder(conn, orderid);
    if (opts.requireUserid !== undefined && o.userid !== opts.requireUserid) {
      throw new CheckoutError('NOT_FOUND', 'Order not found');
    }
    if (!['Pending', 'Confirmed', 'Processing'].includes(o.orderstatus)) {
      throw new CheckoutError('INVALID_STATE', `Cannot cancel an order that is ${o.orderstatus}`);
    }
    const owed = totalPaidCents(o) - toCents(o.refunded_amount);
    const refundable = o.paymentmethod === 'Card' && ['Confirmed', 'Partially Refunded'].includes(o.paymentstatus) && owed > 0;
    if (refundable) {
      // Refund first: if Stripe rejects it, the transaction rolls back and nothing changes.
      await refundOrderPayment(conn, o, owed);
      refunded = owed / 100;
      await conn.query(`UPDATE payments SET paymentstatus = 'Refunded', refunded_amount = $2 WHERE orderid = $1`, [orderid, totalPaidCents(o) / 100]);
    } else if (o.paymentstatus === 'Pending') {
      await conn.query(`UPDATE payments SET paymentstatus = 'Cancelled' WHERE orderid = $1`, [orderid]);
    } else if (o.paymentmethod === 'Gift Card' && o.paymentstatus === 'Confirmed') {
      await conn.query(`UPDATE payments SET paymentstatus = 'Refunded' WHERE orderid = $1`, [orderid]);
    }
    await conn.query(`UPDATE orders SET orderstatus = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP WHERE orderid = $1`, [orderid]);
    // Restore live lines first: lines a seller already cancelled were put back at that time.
    await restoreStockForOrder(conn, orderid);
    await conn.query(`UPDATE orderitems SET fulfilment_status = 'Cancelled' WHERE orderid = $1`, [orderid]);
    if (o.coupon_code) await releaseCoupon(conn, o.userid, o.coupon_code);
    await restoreGiftCard(conn, orderid);
    await restoreOrderCredit(conn, orderid);
    await restoreOrderLoyalty(conn, orderid);
    await cancelAffiliateConversion(orderid, conn);
    await record(conn, orderid, 'Cancelled', opts.note, opts.by);
  });
  notifyOrder('order_cancelled', orderid);
  if (refunded) notifyOrder('refund_issued', orderid, { refunded });
  emit('order.cancelled', { orderid, refunded });
};

/**
 * Refunds some or all of a paid order. A full refund marks the order
 * Refunded; `restock` returns the goods to inventory (use for returns, not
 * for goodwill refunds where the customer keeps the item).
 */
export const refundOrder = async (
  orderid: number,
  opts: { amount?: number; by?: number; note?: string; restock?: boolean } = {},
): Promise<{ refunded: number; full: boolean }> => {
  let result = { refunded: 0, full: false };
  await withTransaction(async conn => {
    const o = await lockOrder(conn, orderid);
    if (o.paymentstatus !== 'Confirmed' && o.paymentstatus !== 'Partially Refunded') {
      throw new CheckoutError('INVALID_STATE', 'Order has no captured payment to refund');
    }
    if (['Cancelled', 'Failed', 'Refunded'].includes(o.orderstatus)) {
      throw new CheckoutError('INVALID_STATE', `Order is already ${o.orderstatus}`);
    }
    if (o.paymentmethod === 'Gift Card') {
      // Paid from a gift card: refunding puts money back on the card, in full or in part.
      const giftLeft = round2(Number(o.gift_card_amount ?? 0));
      const want = opts.amount === undefined ? toCents(giftLeft) : toCents(opts.amount);
      if (want <= 0 || want > toCents(giftLeft)) {
        throw new CheckoutError('INVALID_STATE', `Refund must be between 0.01 and ${giftLeft.toFixed(2)}`);
      }
      const full = want === toCents(giftLeft);
      if (!full) {
        if (o.gift_card_id) await conn.query(`UPDATE giftcards SET balance = balance + $2 WHERE cardid = $1`, [o.gift_card_id, want / 100]);
        await conn.query(`UPDATE orders SET gift_card_amount = GREATEST(gift_card_amount - $2, 0) WHERE orderid = $1`, [orderid, want / 100]);
        await conn.query(`UPDATE payments SET refunded_amount = COALESCE(refunded_amount, 0) + $2, paymentstatus = 'Partially Refunded' WHERE orderid = $1`, [orderid, want / 100]);
        await record(conn, orderid, o.orderstatus, opts.note ?? `Refunded ${(want / 100).toFixed(2)} to the gift card`, opts.by);
        result = { refunded: want / 100, full: false };
        return;
      }
      await conn.query(`UPDATE payments SET paymentstatus = 'Refunded', refunded_amount = $2 WHERE orderid = $1`, [orderid, giftLeft]);
      await conn.query(`UPDATE orders SET orderstatus = 'Refunded' WHERE orderid = $1`, [orderid]);
      const back = await restoreGiftCard(conn, orderid);
      if (o.coupon_code) await releaseCoupon(conn, o.userid, o.coupon_code);
      await restoreOrderCredit(conn, orderid);
      await restoreOrderLoyalty(conn, orderid);
      if (opts.restock) await restoreStockForOrder(conn, orderid);
      await cancelAffiliateConversion(orderid, conn);
      await record(conn, orderid, 'Refunded', opts.note ?? `Returned ${back.toFixed(2)} to the gift card`, opts.by);
      result = { refunded: back, full: true };
      return;
    }
    const remaining = totalPaidCents(o) - toCents(o.refunded_amount);
    const want = opts.amount === undefined ? remaining : toCents(opts.amount);
    if (want <= 0 || want > remaining) {
      throw new CheckoutError('INVALID_STATE', `Refund must be between 0.01 and ${(remaining / 100).toFixed(2)}`);
    }
    if (o.paymentmethod === 'Card') await refundOrderPayment(conn, o, want);

    const full = want === remaining;
    await conn.query(
      `UPDATE payments SET refunded_amount = refunded_amount + $2, paymentstatus = $3 WHERE orderid = $1`,
      [orderid, want / 100, full ? 'Refunded' : 'Partially Refunded']);
    if (full) {
      await conn.query(`UPDATE orders SET orderstatus = 'Refunded' WHERE orderid = $1`, [orderid]);
      if (o.coupon_code) await releaseCoupon(conn, o.userid, o.coupon_code);
      await restoreGiftCard(conn, orderid);
      await restoreOrderCredit(conn, orderid);
      await restoreOrderLoyalty(conn, orderid);
      if (opts.restock) await restoreStockForOrder(conn, orderid);
      await cancelAffiliateConversion(orderid, conn);
    }
    await record(conn, orderid, full ? 'Refunded' : o.orderstatus, opts.note ?? `Refunded ${(want / 100).toFixed(2)}`, opts.by);
    result = { refunded: want / 100, full };
  });
  notifyOrder('refund_issued', orderid, { refunded: result.refunded });
  if (result.refunded > 0) emit('order.refunded', { orderid, refunded: result.refunded, full: result.full });
  return result;
};

/**
 * Reconciles a refund made outside this app (e.g. the Stripe dashboard),
 * reported by the charge.refunded webhook. Uses Stripe's absolute total, so
 * replays and our own refunds echoing back are harmless.
 */
export const syncRefundFromStripe = async (intentId: string, amountRefundedMinor: number): Promise<void> => {
  let notified: number | null = null;
  let refundedBase = 0;
  await withTransaction(async conn => {
    let row = (await conn.query(`SELECT orderid FROM payments WHERE paymentgateway_id = $1`, [intentId])).rows[0];
    let balanceIntent = false;
    if (!row) {
      // A pre-order balance is a second PaymentIntent, remembered on the order rather than in payments.
      row = (await conn.query(`SELECT orderid FROM orders WHERE balance_payment_intent = $1`, [intentId])).rows[0];
      balanceIntent = true;
    }
    if (!row) return;
    const o = await lockOrder(conn, row.orderid);
    const balancePaidBase = toCents(o.balance_paid_amount ?? 0);
    const balanceRefundedBase = toCents(o.balance_refunded_amount ?? 0);
    const previousTotalRefunded = toCents(o.refunded_amount);
    const mainRefundedBase = Math.max(0, previousTotalRefunded - balanceRefundedBase);
    let newBalanceRefundedBase = balanceRefundedBase;
    let newMainRefundedBase = mainRefundedBase;
    let newMainChargeRefundedMinor = Number(o.refunded_charge_minor ?? 0);

    if (balanceIntent) {
      const capped = Math.min(amountRefundedMinor, balancePaidBase);
      if (capped <= balanceRefundedBase) return;
      newBalanceRefundedBase = capped;
      await conn.query(`UPDATE orders SET balance_refunded_amount = $2 WHERE orderid = $1`, [row.orderid, capped / 100]);
    } else {
      // Stripe reports in the currency charged; bring it back to the store's currency by the share of the charge refunded.
      const chargedMinor = o.charge_minor === null || o.charge_minor === undefined ? null : Number(o.charge_minor);
      const mainPaidBase = toCents(o.paid_amount);
      const mainRefunded = chargedMinor === null
        ? Math.min(amountRefundedMinor, mainPaidBase)
        : amountRefundedMinor >= chargedMinor ? mainPaidBase : Math.round((mainPaidBase * amountRefundedMinor) / chargedMinor);
      if (mainRefunded <= mainRefundedBase) return;
      newMainRefundedBase = mainRefunded;
      if (amountRefundedMinor > newMainChargeRefundedMinor) newMainChargeRefundedMinor = amountRefundedMinor;
    }

    const totalPaidBase = totalPaidCents(o);
    const newTotalRefundedBase = newBalanceRefundedBase + newMainRefundedBase;
    const full = totalPaidBase > 0 && newTotalRefundedBase >= totalPaidBase;
    await conn.query(
      `UPDATE payments SET refunded_amount = $2, refunded_charge_minor = GREATEST(COALESCE(refunded_charge_minor, 0), $4), paymentstatus = $3 WHERE orderid = $1`,
      [row.orderid, newTotalRefundedBase / 100, full ? 'Refunded' : 'Partially Refunded', newMainChargeRefundedMinor]);
    if (full && !['Cancelled', 'Refunded'].includes(o.orderstatus)) {
      await conn.query(`UPDATE orders SET orderstatus = 'Refunded' WHERE orderid = $1`, [row.orderid]);
      if (o.coupon_code) await releaseCoupon(conn, o.userid, o.coupon_code);
      await restoreGiftCard(conn, row.orderid);
      await restoreOrderCredit(conn, row.orderid);
      await restoreOrderLoyalty(conn, row.orderid);
      await cancelAffiliateConversion(row.orderid, conn);
      await record(conn, row.orderid, 'Refunded', 'Refunded via Stripe');
    }
    notified = row.orderid;
    refundedBase = (newTotalRefundedBase - previousTotalRefunded) / 100;
  });
  if (notified && refundedBase > 0) notifyOrder('refund_issued', notified, { refunded: refundedBase });
};

// ---------------------------------------------------------------- returns

export const requestReturn = async (userid: number, orderid: number, reason: string): Promise<{ returnid: number }> => {
  const o = (await client.query(
    `SELECT orderstatus, delivered_at FROM orders WHERE orderid = $1 AND userid = $2`, [orderid, userid])).rows[0];
  if (!o) throw new CheckoutError('NOT_FOUND', 'Order not found');
  if (o.orderstatus !== 'Delivered') throw new CheckoutError('INVALID_STATE', 'Only delivered orders can be returned');
  // Each product can have its own window, or be final sale. The order may be returned while any returnable item is inside its window.
  const items = (await client.query(
    `SELECT p.final_sale, COALESCE(p.return_window_days, $2) AS days
     FROM orderitems oi JOIN products p ON p.productid = oi.productid WHERE oi.orderid = $1 AND oi.fulfilment_status <> 'Cancelled'`,
    [orderid, getConfig().returnWindowDays])).rows as { final_sale: boolean; days: number }[];
  const returnable = items.filter(i => !i.final_sale && i.days > 0);
  if (items.length && !returnable.length) {
    throw new CheckoutError('INVALID_STATE', items.every(i => i.final_sale) ? 'Everything in this order was final sale, so it cannot be returned' : 'Nothing in this order can be returned');
  }
  const days = returnable.length ? Math.max(...returnable.map(i => Number(i.days))) : getConfig().returnWindowDays;
  if (o.delivered_at && Date.now() - new Date(o.delivered_at).getTime() > days * 86_400_000) {
    throw new CheckoutError('INVALID_STATE', `The ${days}-day return window has passed`);
  }
  try {
    const r = await client.query(
      `INSERT INTO return_requests (orderid, userid, reason) VALUES ($1,$2,$3) RETURNING returnid`, [orderid, userid, reason]);
    notifyOrder('return_update', orderid, { returnStatus: 'Requested' });
    emit('order.return_requested', { orderid, returnid: r.rows[0].returnid, reason });
    return { returnid: r.rows[0].returnid };
  } catch (err: any) {
    if (err.code === '23505') throw new CheckoutError('INVALID_STATE', 'A return is already open for this order');
    throw err;
  }
};

const RETURN_FLOW: Record<string, string[]> = {
  Requested: ['Approved', 'Rejected'],
  Approved: ['Received', 'Rejected'],
  Received: ['Refunded'],
  Rejected: [],
  Refunded: [],
};

/** Admin moves a return along; "Refunded" refunds the order in full and restocks the goods. */
export const updateReturn = async (
  returnid: number,
  to: 'Approved' | 'Rejected' | 'Received' | 'Refunded',
  opts: { by?: number; note?: string } = {},
): Promise<void> => {
  const r = (await client.query(`SELECT orderid, status FROM return_requests WHERE returnid = $1`, [returnid])).rows[0];
  if (!r) throw new CheckoutError('NOT_FOUND', 'Return not found');
  if (!RETURN_FLOW[r.status]?.includes(to)) {
    throw new CheckoutError('INVALID_STATE', `Cannot move a return from ${r.status} to ${to}`);
  }
  if (to === 'Refunded') {
    // Order must exist as refundable; this throws (and leaves the return untouched) if Stripe refuses.
    await refundOrder(r.orderid, { by: opts.by, note: `Return #${returnid} refunded`, restock: true });
  }
  await client.query(
    `UPDATE return_requests SET status = $2, admin_note = COALESCE($3, admin_note), updatedat = CURRENT_TIMESTAMP WHERE returnid = $1`,
    [returnid, to, opts.note ?? null]);
  notifyOrder('return_update', r.orderid, { returnStatus: to, note: opts.note ?? '' });
};
