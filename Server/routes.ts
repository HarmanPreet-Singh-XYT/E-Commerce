import express from 'express';
import { getConfig, getStoreText, getTextSetting } from './lib/config';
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
import apiV1 from './routes/apiV1'
import redirects from './routes/redirects'
import apiDocs from './routes/apiDocs'
import seller from './routes/seller'
import sellersPublic from './routes/sellersPublic'
import messages from './routes/messages'
import wishlistShare from './routes/wishlistShare'
import catalog from './routes/catalog';
import newsletter from './routes/newsletter';
import twoFactor from './routes/twoFactor'
import preorder from './routes/preorder'
import quotes from './routes/quotes'
import onboarding from './routes/onboarding'
import sellerExtras from './routes/sellerExtras'
import affiliates from './routes/affiliates'
import referrals from './routes/referrals'
import loyalty from './routes/loyalty'
import boosts from './routes/boosts'
import campaigns from './routes/campaigns'
import analytics from './routes/analytics'
import feed from './routes/feed'
import riders from './routes/riders'
import channels from './routes/channels'
import aiChat from './routes/aiChat'
import savedCards from './routes/savedCards'
import { issueFormToken } from './lib/botguard';
import { baseCode, enabledCurrencies } from './lib/currency';
import { aiConfigured } from './lib/ai';
import { authRateLimiterMiddleware, clientIp, keyedLimiter, contactLimiter, couponLimiter, otpSendLimiter, signinLimiter } from './middleware/rateLimit';
import { requireUser } from './lib/auth';
import { client } from './data/DB';
import { serveUpload, uploadSettings } from './lib/uploads';
import { demoMode } from './lib/demo';
import requireAdmin, { auditAdmin } from './middleware/adminAuth';
const router = express.Router();
router.use('/user/signup', authRateLimiterMiddleware);
router.use('/user/signin', authRateLimiterMiddleware, signinLimiter);
router.use('/user/demo-signin', authRateLimiterMiddleware);
router.use('/user/resend-confirmation', authRateLimiterMiddleware);
router.use('/user/send-forgot-otp', authRateLimiterMiddleware, otpSendLimiter);
router.use('/user/reset-password', authRateLimiterMiddleware, signinLimiter);
router.use('/contact', contactLimiter);
// Store-wide facts the shop front shows (e.g. the free-shipping banner), so the text can never disagree with the real rules.
router.get('/store-info', (_req, res) => {
  const t = getConfig().freeShippingThreshold;
  res.set('Cache-Control', 'public, max-age=60').json({
    freeShippingThreshold: Number.isFinite(t) ? t : null,
    announcement: getStoreText(),
    maintenance: getConfig().maintenanceMode,
    demoMode: demoMode(),
    analytics: {
      ga4: getTextSetting('ga4Id'), gtm: getTextSetting('gtmId'), meta: getTextSetting('metaPixelId'),
      tiktok: getTextSetting('tiktokPixelId'), plausible: getTextSetting('plausibleDomain'),
    },
    aiConfigured: aiConfigured(),
  });
});
// The currencies a shopper can see prices and pay in (rates already include the store's conversion markup).
router.get('/currencies', async (_req, res) => {
  try { res.set('Cache-Control', 'public, max-age=60').json({ base: baseCode(), currencies: await enabledCurrencies() }); }
  catch (err) { console.error(err); res.status(500).json({ error: 'Internal Server Error' }); }
});
// The form token a page asks for when it shows a public form (see lib/botguard).
router.get('/form-token', keyedLimiter(300, 60, req => clientIp(req), 'Please slow down.'), (_req, res) => { res.set('Cache-Control', 'no-store').json({ token: issueFormToken() }); });
router.use('/auth/google', authRateLimiterMiddleware);

// Everything below acts on one customer's data. The session token decides who
// that is; a userID supplied in the body or URL can only ever match it.
router.use([
  '/cart-payment-on-delivery', '/cart-card', '/create/cart-payment', '/checkout-cart/product-details/:userID',
  '/payment-on-delivery', '/card', '/create/payment', '/checkout/quote', '/coupon', '/orders/status',
  '/user/addresses', '/user/cart-items', '/user/wishlist-items', '/user/coupons', '/user/all-data', '/user/orders',
  '/user/returns', '/user/cart/merge', '/user/preferences', '/user/wishlist', '/user/resend-verification', '/user/export', '/user/delete-account', '/user/logout', '/user/insert', '/user/delete', '/user/order-detail', '/user/invoice', '/update',
  '/review/create', '/review/edit', '/review/delete', '/seller', '/messages', '/user/2fa', '/user/saved-cards',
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
router.use('/seller',sellerExtras);
router.use('/affiliate', affiliates);
router.use('/referral', referrals);
router.use('/loyalty', loyalty);
router.use('/boost', boosts);
router.use('/', campaigns);
router.use('/analytics', analytics);
router.use('/rider', riders);
router.use('/', feed);
router.use('/channels', channels);
router.use('/ai', aiChat);
router.use('/',onboarding);
router.use('/messages',messages);
router.use('/user/2fa',twoFactor);
router.use('/',preorder);
router.use('/user/saved-cards',savedCards);
router.use('/',wishlistShare);
router.use('/',sellersPublic);
router.use('/',catalog);
router.use('/',quotes);
router.use('/',newsletter);
router.get('/upload-settings', uploadSettings);
router.get('/uploads/:name', serveUpload);
router.use('/',seo);
router.use('/',account);
router.use('/',guest);
router.use('/',cartMerge);
router.use('/',account2);
router.use('/',apiV1);
router.use('/',redirects);
router.use('/',apiDocs);
export default router;