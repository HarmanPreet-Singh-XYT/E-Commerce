import { checkSchema, ParamSchema } from '../lib/expressValidator';

const int = (where: 'body' | 'params' | 'query', optional = false): ParamSchema => ({
  in: [where],
  optional: optional ? { options: { values: 'undefined' } } : undefined,
  isInt: { options: { min: 1, max: 2_147_483_647 } },
  toInt: true,
  errorMessage: 'Must be a positive integer',
});

const couponCode: ParamSchema = {
  in: ['body'],
  optional: { options: { values: 'falsy' } },
  isString: true,
  trim: true,
  toUpperCase: true,
  matches: { options: /^[A-Z0-9_-]{3,50}$/ },
  errorMessage: 'Invalid coupon code',
};

/** The currency the customer pays in (3 letters). Whether it is on is checked when the order or payment is made. */
const currency: ParamSchema = { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, toUpperCase: true, matches: { options: /^[A-Z]{3}$/ }, errorMessage: 'Invalid currency' };
const giftCardCode: ParamSchema = { ...couponCode, errorMessage: 'Invalid gift card code' };
const giftOnly: ParamSchema = { in: ['body'], optional: true, isBoolean: true, toBoolean: true };
/** Delivery service the shopper picked. The server still checks it serves their country before using its price. */
const shippingServiceId: ParamSchema = { in: ['body'], optional: { options: { values: 'falsy' } }, isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true, errorMessage: 'Invalid delivery option' };
/** Referral code stored in the browser when someone followed an affiliate link. */
const affiliateCode: ParamSchema = { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, toLowerCase: true, matches: { options: /^[a-z0-9_-]{3,32}$/ }, errorMessage: 'Invalid referral code' };

const quantity: ParamSchema = {
  in: ['body'],
  optional: true,
  isInt: { options: { min: 1, max: 20 } },
  toInt: true,
  errorMessage: 'Quantity must be between 1 and 20',
};

const paymentid: ParamSchema = {
  in: ['body'],
  isString: true,
  trim: true,
  isLength: { options: { min: 3, max: 255 } },
  matches: { options: /^[A-Za-z0-9_]+$/ },
  errorMessage: 'Invalid payment id',
};

// 0 means "this product has no colour/size options".
const optionId = (where: 'body' | 'params' | 'query'): ParamSchema => ({ in: [where], isInt: { options: { min: 0, max: 2_147_483_647 } }, toInt: true, errorMessage: 'Must be a non-negative integer' });

export const codOrderSchema = checkSchema({
  userid: int('body'), productid: int('body'), colorid: optionId('body'), sizeid: optionId('body'), quantity, couponCode, giftCardCode, giftOnly, currency, shippingServiceId, affiliateCode,
});

export const cardOrderSchema = checkSchema({
  userid: int('body'), productid: int('body'), colorid: optionId('body'), sizeid: optionId('body'), paymentid,
});

export const productIntentSchema = checkSchema({
  item: int('body'), userID: int('body'), colorID: optionId('body'), sizeID: optionId('body'), quantity, couponCode, giftCardCode, currency, shippingServiceId, affiliateCode,
});

export const cartUserSchema = checkSchema({ userID: int('body'), couponCode, giftCardCode, giftOnly, currency, shippingServiceId, affiliateCode });
export const cartUserParamSchema = checkSchema({ userID: int('params') });
export const cartCardOrderSchema = checkSchema({ userID: int('body'), paymentid });

export const quoteSchema = checkSchema({
  userid: int('body'),
  productid: int('body', true), colorid: { ...optionId('body'), optional: { options: { values: 'undefined' as const } } }, sizeid: { ...optionId('body'), optional: { options: { values: 'undefined' as const } } }, quantity,
  method: { in: ['body'], isIn: { options: [['cod', 'card', 'gift']] }, errorMessage: 'method must be cod, card or gift' },
  couponCode, giftCardCode, shippingServiceId, affiliateCode,
});

export const couponValidateSchema = checkSchema({
  userid: int('body'),
  code: { in: ['body'], isString: true, trim: true, toUpperCase: true, matches: { options: /^[A-Z0-9_-]{3,50}$/ } },
  subtotal: { in: ['body'], isFloat: { options: { min: 0 } }, toFloat: true },
});

export const giftCardValidateSchema = checkSchema({
  code: { in: ['body'], isString: true, trim: true, toUpperCase: true, matches: { options: /^[A-Z0-9_-]{3,50}$/ } },
});
