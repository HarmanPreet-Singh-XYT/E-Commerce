import express from 'express';
import userUpdate from './routes/userUpdate'
import authentication from './routes/authentication';
import userOTP from './routes/userOTP';
import products from './routes/products';
import userDetails from './routes/userDetails'
import siteData from './routes/siteData'
import productCheckout from './routes/productCheckout'
import cartCheckout from './routes/cartCheckout'
import homeData from './routes/homeData'
import support from './routes/support'
import customerOrders from './routes/customerOrders'
import admin from './routes/admin'
import seo from './routes/seo'
import account from './routes/account'
import guest from './routes/guest'
import cartMerge from './routes/cartMerge'
import account2 from './routes/account2'
import seller from './routes/seller'
import sellersPublic from './routes/sellersPublic'
import messages from './routes/messages'
import { authRateLimiterMiddleware, contactLimiter, couponLimiter, otpSendLimiter, signinLimiter } from './middleware/rateLimit';
import { requireUser } from './lib/auth';
import { serveUpload, uploadSettings } from './lib/uploads';
import requireAdmin, { auditAdmin } from './middleware/adminAuth';
const router = express.Router();
router.use('/user/signup', authRateLimiterMiddleware);
router.use('/user/signin', authRateLimiterMiddleware, signinLimiter);
router.use('/user/resend-confirmation', authRateLimiterMiddleware);
router.use('/user/send-forgot-otp', authRateLimiterMiddleware, otpSendLimiter);
router.use('/user/reset-password', authRateLimiterMiddleware, signinLimiter);
router.use('/contact', contactLimiter);
router.use('/auth/google', authRateLimiterMiddleware);

// Everything below acts on one customer's data. The session token decides who
// that is; a userID supplied in the body or URL can only ever match it.
router.use([
  '/cart-payment-on-delivery', '/cart-card', '/create/cart-payment', '/checkout-cart/product-details/:userID',
  '/payment-on-delivery', '/card', '/create/payment', '/checkout/quote', '/coupon', '/orders/status',
  '/user/addresses', '/user/cart-items', '/user/wishlist-items', '/user/coupons', '/user/all-data', '/user/orders',
  '/user/returns', '/user/cart/merge', '/user/preferences', '/user/wishlist', '/user/resend-verification', '/user/export', '/user/delete-account', '/user/insert', '/user/delete', '/user/order-detail', '/user/invoice', '/update',
  '/review/create', '/review/edit', '/review/delete', '/seller', '/messages',
], requireUser);
router.use('/coupon', couponLimiter);
// Catalogue writes are admin-only.
router.use('/product/create', requireAdmin, auditAdmin);

router.use('/', authentication);
router.use('/update', userUpdate);
router.use('/', userOTP);
router.use('/',products);
router.use('/',userDetails);
router.use('/',siteData);
router.use('/',productCheckout);
router.use('/',cartCheckout);
router.use('/',homeData);
router.use('/',support);
router.use('/',customerOrders);
router.use('/admin',admin);
router.use('/seller',seller);
router.use('/messages',messages);
router.use('/',sellersPublic);
router.get('/upload-settings', uploadSettings);
router.get('/uploads/:name', serveUpload);
router.use('/',seo);
router.use('/',account);
router.use('/',guest);
router.use('/',cartMerge);
router.use('/',account2);
export default router;