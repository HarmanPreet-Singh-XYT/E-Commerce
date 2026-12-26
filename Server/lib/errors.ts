import { log } from './logger';

export type CheckoutErrorCode =
  | 'PRODUCT_NOT_FOUND' | 'ADDRESS_MISSING' | 'OUT_OF_STOCK' | 'COUPON_INVALID'
  | 'EMPTY_CART' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID_STATE' | 'PAYMENT_NOT_VERIFIED' | 'PRICE_CHANGED' | 'EMAIL_NOT_VERIFIED' | 'GIFT_CARD_INVALID' | 'INVALID' | 'SHIPPING_UNAVAILABLE';

const STATUS: Record<CheckoutErrorCode, number> = {
  PRODUCT_NOT_FOUND: 404, ADDRESS_MISSING: 404, OUT_OF_STOCK: 409, COUPON_INVALID: 422,
  EMPTY_CART: 404, FORBIDDEN: 403, NOT_FOUND: 404, INVALID_STATE: 409, PAYMENT_NOT_VERIFIED: 402, PRICE_CHANGED: 409, EMAIL_NOT_VERIFIED: 403, GIFT_CARD_INVALID: 422, INVALID: 400, SHIPPING_UNAVAILABLE: 409,
};

export class CheckoutError extends Error {
  readonly status: number;
  constructor(readonly code: CheckoutErrorCode, message: string, readonly details?: unknown) {
    super(message);
    this.status = STATUS[code];
  }
}

/** Maps a thrown error to an HTTP response body; unknown errors become 500s. */
/** The AI provider is not set up, refused us, or answered with nothing. The shopper sees a plain message; the operator has the detail in the log. */
export class AiError extends Error {
  constructor(public status: 502 | 503, message: string, public code?: string) { super(message); }
}

export const toHttp = (err: unknown): { status: number; body: { error: string; code?: string; details?: unknown } } => {
  if (err instanceof CheckoutError) {
    return { status: err.status, body: { error: err.message, code: err.code, details: err.details } };
  }
  if (err instanceof AiError) return { status: err.status, body: { error: err.message, ...(err.code ? { code: err.code } : {}) } };
  // The card provider rejecting our key or being unreachable is a configuration/outage problem, not a bug in the request:
  // still logged for the operator, but answered as "unavailable" so the page can offer another way to pay.
  const stripeType = (err as { type?: string } | null)?.type;
  if (stripeType === 'StripeAuthenticationError' || stripeType === 'StripeConnectionError' || stripeType === 'StripePermissionError') {
    log.error('card payment provider unavailable', err);
    return { status: 503, body: { error: 'Card payments are temporarily unavailable. Please choose Payment on delivery or try again later.', code: 'PAYMENT_UNAVAILABLE' } };
  }
  // A 500 is the one case where the operator needs the stack: log it structured so it
  // can be found by request id rather than as an untagged console line.
  log.error('unhandled error', err);
  return { status: 500, body: { error: 'Internal Server Error' } };
};
