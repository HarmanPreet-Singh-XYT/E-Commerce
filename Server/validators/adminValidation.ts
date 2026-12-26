import { IMAGE_REF_MESSAGE, isImageRef } from '../lib/uploads';
import { checkSchema, ParamSchema } from '../lib/expressValidator';

const id = (where: 'params' | 'body' = 'params'): ParamSchema => ({
  in: [where], isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true, errorMessage: 'Invalid id',
});
const pager: Record<string, ParamSchema> = {
  page: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 1_000_000 } }, toInt: true },
  limit: { in: ['query'], optional: true, isInt: { options: { min: 1, max: 100 } }, toInt: true },
};

export const adminOrdersQuery = checkSchema({
  ...pager,
  status: { in: ['query'], optional: true, isIn: { options: [['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Failed', 'Refunded']] } },
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
});
export const adminIdParam = checkSchema({ id: id() });
export const adminOrderStatus = checkSchema({
  id: id(),
  status: { in: ['body'], isIn: { options: [['Processing', 'Shipped', 'Delivered', 'Cancelled']] }, errorMessage: 'Invalid status' },
  trackingnumber: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 3, max: 100 } } },
  carrier: { in: ['body'], optional: true, isIn: { options: [['UPS', 'FedEx', 'USPS', 'DHL', 'Royal Mail', 'Other']] } },
  note: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 500 } } },
});
export const adminRefund = checkSchema({
  id: id(),
  amount: { in: ['body'], optional: true, isFloat: { options: { gt: 0 } }, toFloat: true },
  note: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 500 } } },
});
export const adminProductsQuery = checkSchema({
  ...pager,
  archived: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
  q: { in: ['query'], optional: true, isString: true, trim: true, isLength: { options: { max: 100 } } },
  lowStock: { in: ['query'], optional: true, isBoolean: true, toBoolean: true },
});
export const adminProductUpdate = checkSchema({
  id: id(),
  title: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { min: 1, max: 255 } } },
  price: { in: ['body'], optional: true, isFloat: { options: { min: 0, max: 99999999 } }, toFloat: true },
  discount: { in: ['body'], optional: true, isFloat: { options: { min: 0, max: 99999999 } }, toFloat: true },
  stock: { in: ['body'], optional: true, isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
});
export const adminStockAdjust = checkSchema({
  id: id(),
  delta: { in: ['body'], isInt: { options: { min: -1_000_000, max: 1_000_000 } }, toInt: true },
});
export const adminReturnsQuery = checkSchema({
  ...pager,
  status: { in: ['query'], optional: true, isIn: { options: [['Requested', 'Approved', 'Rejected', 'Received', 'Refunded']] } },
});
export const adminReturnUpdate = checkSchema({
  id: id(),
  status: { in: ['body'], isIn: { options: [['Approved', 'Rejected', 'Received', 'Refunded']] }, errorMessage: 'Invalid status' },
  note: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 500 } } },
});
export const adminCouponCreate = checkSchema({
  code: { in: ['body'], isString: true, trim: true, toUpperCase: true, matches: { options: /^[A-Z0-9_-]{3,50}$/ } },
  description: { in: ['body'], optional: true, isString: true, trim: true, isLength: { options: { max: 255 } } },
  discounttype: { in: ['body'], optional: true, isIn: { options: [['percentage', 'fixed', 'free_shipping']] } },
  discountpercentage: { in: ['body'], optional: { options: { values: 'falsy' } }, isFloat: { options: { min: 0, max: 100 } }, toFloat: true },
  discountamount: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 99_999_999 } }, toFloat: true },
  label: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 40 } } },
  maxdiscountamount: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0 } }, toFloat: true },
  minpurchaseamount: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0 } }, toFloat: true },
  validfrom: { in: ['body'], optional: { options: { values: 'null' } }, isISO8601: true },
  validuntil: { in: ['body'], optional: { options: { values: 'null' } }, isISO8601: true },
  usage_limit: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 1 } }, toInt: true },
  is_public: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  free_shipping: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
});
export const adminCouponActive = checkSchema({
  id: id(),
  active: { in: ['body'], isBoolean: true, toBoolean: true },
});
export const adminShippingRate = checkSchema({
  country: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 56 } }, errorMessage: 'Country (or *) is required' },
  label: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 100 } } },
  rate: { in: ['body'], isFloat: { options: { min: 0, max: 100000 } }, toFloat: true },
  free_over: { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0 } }, toFloat: true },
});
export const adminProductCreate = checkSchema({
  title: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 255 } } },
  description: { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 10000 } } },
  categoryID: { in: ['body'], isInt: { options: { min: 1 } }, toInt: true },
  price: { in: ['body'], isFloat: { options: { min: 0, max: 99999999 } }, toFloat: true },
  discount: { in: ['body'], isFloat: { options: { min: 0, max: 99999999 } }, toFloat: true, errorMessage: 'Selling price is required' },
  stock: { in: ['body'], isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
  tags: { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 255 } } },
  isNew: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  isSale: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  brandID: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 1, max: 2_147_483_647 } }, toInt: true },
  returnWindowDays: { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 0, max: 365 } }, toInt: true },
  finalSale: { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  taxClass: { in: ['body'], optional: true, isIn: { options: [['standard', 'reduced', 'zero', 'exempt']] } },
  'images': { in: ['body'], isArray: { options: { min: 1, max: 10 } }, errorMessage: 'At least one image is required' },
  'images.*.link': { in: ['body'], custom: { options: isImageRef }, errorMessage: IMAGE_REF_MESSAGE },
  'images.*.alt': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 200 } } },
  'colors': { in: ['body'], optional: true, isArray: { options: { max: 20 } } },
  'colors.*.name': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 50 } } },
  'colors.*.class': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 100 } } },
  'colors.*.stock': { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000) }, errorMessage: 'Stock must be a whole number, or empty' },
  'sizes': { in: ['body'], optional: true, isArray: { options: { max: 30 } } },
  'sizes.*.name': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 10 } } },
  'sizes.*.stock': { in: ['body'], optional: { options: { values: 'undefined' } }, custom: { options: (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000) }, errorMessage: 'Stock must be a whole number, or empty' },
  'sizes.*.inStock': { in: ['body'], optional: true, isBoolean: true, toBoolean: true },
  // Stock for one colour + size pair, by position in the colours and sizes lists above (they have no ids yet).
  'variants': { in: ['body'], optional: true, isArray: { options: { max: 600 } } },
  'variants.*.color': { in: ['body'], isInt: { options: { min: 0, max: 19 } }, toInt: true },
  'variants.*.size': { in: ['body'], isInt: { options: { min: 0, max: 29 } }, toInt: true },
  'variants.*.stock': { in: ['body'], optional: { options: { values: 'null' } }, isInt: { options: { min: 0, max: 1_000_000 } }, toInt: true },
  'variants.*.price': { in: ['body'], optional: { options: { values: 'null' } }, isFloat: { options: { min: 0, max: 999999.99 } }, toFloat: true },
  // Structured specifications shown in the product page's Specifications tab.
  'specs': { in: ['body'], optional: true, isArray: { options: { max: 100 } } },
  'specs.*.group': { in: ['body'], optional: { options: { values: 'falsy' } }, isString: true, trim: true, isLength: { options: { max: 80 } } },
  'specs.*.label': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 120 } }, errorMessage: 'Each specification needs a label' },
  'specs.*.value': { in: ['body'], isString: true, trim: true, isLength: { options: { min: 1, max: 1000 } }, errorMessage: 'Each specification needs a value' },
});
export const adminArchive = checkSchema({
  id: id(),
  archived: { in: ['body'], isBoolean: true, toBoolean: true },
});
const categoryName: ParamSchema = { in: ['body'], isString: true, trim: true, isLength: { options: { min: 2, max: 50 } }, errorMessage: 'Name must be 2-50 characters' };
const categoryMain: ParamSchema = { in: ['body'], isString: true, trim: true, toUpperCase: true, matches: { options: /^[A-Z][A-Z &-]{1,14}$/ }, errorMessage: 'Main category must be 2-15 capital letters' };
export const adminCategoryCreate = checkSchema({ name: categoryName, maincategory: categoryMain });
export const adminCategoryUpdate = checkSchema({
  id: id(),
  name: { ...categoryName, optional: true },
  maincategory: { ...categoryMain, optional: true },
});
export const adminAssignCoupon = checkSchema({ id: id(), userid: id('body') });
