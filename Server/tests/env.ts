/** Test environment. Must be imported before any app module reads process.env. */
process.env.DB_HOST ??= 'localhost';
process.env.DB_PORT ??= '55432';
process.env.DB_USER ??= 'postgres';
process.env.DB_PASS ??= 'test';
process.env.DB_NAME ??= 'ecommerce_test';
process.env.API_SECRET = 'test-api-secret';
process.env.BOT_PROTECTION = 'off'; // botguard.test.ts turns it on for itself
process.env.JWT_ENCRYPTION_KEY = 'test-jwt-key';
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.FRONTEND_SERVER_ORIGIN = 'http://localhost:3000';
process.env.GOOGLE_CLIENT_ID ??= 'x';
process.env.GOOGLE_CLIENT_SECRET ??= 'x';
delete process.env.SMTP_HOST;
delete process.env.FREE_SHIPPING_THRESHOLD;
delete process.env.TAX_RATE_PERCENT;
// The per-IP limiters would throttle the test suite itself; the per-account limiters are left real.
process.env.RATE_LIMIT_PER_SECOND = '100000';
process.env.AUTH_RATE_LIMIT_PER_MINUTE = '100000';
