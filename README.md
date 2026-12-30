# Full-Stack E-Commerce Platform

Welcome to the repository for our full-stack, multi-vendor E-Commerce platform built using the modern **PERN Stack** (PostgreSQL, Express 5, React 19, Node.js) and **Next.js 16**. This project delivers a high-performance, responsive online shopping experience with secure transaction processing, dynamic product catalogs, seller and rider portals, an operations back office, growth tools and custom analytics.

![Desktop](/website-demo-image/desktop.png)
![Mobile](/website-demo-image/mobile.png)
![Showcase1](/website-demo-image/1.png)
![Showcase2](/website-demo-image/2.png)

---

## Features

### Storefront & shopping
- **Next-Gen Tech Stack:** **Next.js 16 (standalone output)**, **React 19**, **Express 5**, **Node 24**, **Tailwind 4**, **TypeScript 7**, PostgreSQL 16+.
- **Dynamic catalog:** categories, subcategories, brands and hand-picked collections. Shoppers browse `/brands`, `/brands/name` and `/collections/name`, filter any product list by brand, and the product page links to its brand.
- **Product options:** colour/size variant configuration with interactive previews and dynamic routing.
- **Product pages:** specifications tab, related "You may also like" products, brand link, seller rating, per-product return window or final sale, tax class, and a "sold out" / "Only N left" state.
- **Size, colour and combination stock:** a size, a colour, or one colour + size pairing can carry its own count on top of the product's stock. Leave it empty and that option is not counted separately. Checkout takes from every count that applies, cancellations and returns give them all back, and a sold-out option is greyed out as the shopper chooses. Admins and sellers set the counts in the product editor, including a colour-by-size grid.
- **Search, filters and sorting:** Postgres full-text search (`tsvector` + trigram typo tolerance), header search suggestions while typing, and price, rating, in-stock and brand filters on search and category lists. Sorting, filters and page number are kept in the URL so a filtered list can be shared. Every results search is logged; **Admin → Search insights** shows what shoppers searched for and did not find.
- **Compare products:** shoppers can select up to four products and compare them side by side at `/compare`.
- **Wishlist and sharing:** wishlist-to-cart, and a read-only link to share a wishlist (which can be switched off again).
- **Pre-orders:** a product can be sold as a pre-order with a release date and optional deposit; the balance is paid later from `/pay-balance/[orderID]`, with a reminder email when it is due.
- **Price on request (quotes):** a product can hide its price and show a quote request form. Admins send an offer with signed accept/decline links, and acceptance posts on a confirmation page so link scanners cannot auto-accept.
- **Unified checkout:** **Online payment** via Stripe Elements (saved cards and Apple Pay / Google Pay once enabled in Stripe) and **Payment on Delivery** with custom fee calculation.
- **Guest checkout & guest cart:** logged-out visitors can build a multi-item cart (kept in their browser, per colour/size, surviving reloads) and check out without an account. Each guest gets an isolated 2-hour session, the receipt goes to their email with a signed link to track the order (`/track`), and no guest session can ever see another customer's data. If the visitor signs in instead, their cart is merged into their account.
- **Coupons, shipping, tax and gift cards:** percentage/fixed/free-shipping coupons (caps, minimums, usage limits, per-customer single use), flat shipping and free-shipping thresholds, destination shipping services with delivery times and carriers, COD fee, tax rates per country/region and product tax class, and gift cards. One pricing function computes quotes, charges and stored totals so they can't disagree.
- **Multiple currencies:** prices, discounts, seller earnings and payouts stay in the store's own currency (`CURRENCY`). In **Admin → Currencies** you switch on the others you want (the rates that ship are rough starting points: set them, or enable `FX_AUTO_REFRESH`) and a currency picker appears in the shop. A shopper sees every price converted, and **card payments are charged in their currency** (Stripe converts and settles to you); cash on delivery is collected in it too. The rate used is saved with each order, so the order page, invoice and email keep showing what the customer paid and **refunds go back in the same currency**, computed from the original charge so rounding never leaves a cent behind. A conversion markup (Admin → Settings) covers the card network's cost. Visitors are shown the currency their browser language suggests when the store offers it, and their own choice is remembered. Admin and seller screens always show the store currency. In another currency every row of a checkout, cart or order is shared out in whole cents so the rows add up exactly to the total that is charged. A gift card is worth a fixed amount of the store currency and is shown that way, with the converted amount as a hint. The free-shipping banner reads the store's real free-shipping setting and converts it.
- **Accounts & privacy:** email confirmation before ordering, password changes need the current password, a reset signs out every session, and customers can download all their data or delete their account (orders are kept, anonymised, for accounting).
- **Two-step sign-in:** any customer, seller or admin can turn on authenticator-app codes (Google Authenticator, 1Password, Authy...) in Account settings: scan a QR code, confirm one code, keep ten single-use recovery codes. Sign-in then asks for a code after the password; a code works once, secrets are encrypted at rest, and Google sign-in is refused for such accounts. An admin can switch it off for someone who lost their phone and codes.
- **Saved cards and wallets:** at card checkout, Stripe's payment form lets a signed-in customer save their card and offers it again next time. Cards are kept by Stripe (we keep only the Stripe customer id) and can be removed under Account settings; erasing the account deletes the Stripe customer.
- **Returns:** customers can cancel before shipping and request returns after delivery; the order page tracks returns, refunds and status history.
- **Storefront essentials:** product listings with sorting and pagination, blog with shareable article URLs, FAQ, contact page, service offerings, legal/policy documents, 404/error/loading pages, per-page titles, addresses for any country, and a cookie banner that holds back analytics until the visitor agrees.
- **Newsletter and dark mode:** a sign-up box in the footer (double opt-in by default, welcome email, one-click unsubscribe; **Admin → Newsletter** lists subscribers) and a light/dark switch on every page that remembers the choice (system setting by default).
- **Store identity:** set `NEXT_PUBLIC_STORE_NAME`, `NEXT_PUBLIC_COMPANY_NAME`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE`, `NEXT_PUBLIC_COMPANY_ADDRESS` (pipe-separated lines) and `NEXT_PUBLIC_SOCIAL_*`; unset details are left out rather than faked. These are compiled in at build time.
- **Maintenance mode:** toggle it in **Admin → Settings** (or `MAINTENANCE_MODE=1`) to show shoppers a maintenance screen while the admin area stays reachable.

### Orders, payments & operations
- **Order lifecycle:** Confirmed → Processing → Shipped → Delivered, plus Cancelled / Failed / Refunded, with a full status history and tracking numbers. Customers can cancel before shipping and request returns after delivery.
- **Payments done properly:** Stripe is the source of truth. Orders are created from a server-side snapshot of the PaymentIntent (the browser can't claim a payment succeeded), a signature-verified webhook confirms/fails payments and syncs refunds, and everything is idempotent.
- **Inventory:** stock is decremented atomically inside the checkout transaction (no overselling under concurrency) and restored on cancellation, failed payment or received return. Stock can be split across **locations** (`/admin/inventory`), moved with **stock transfers**, and reconciled with aggregate stock.
- **Inventory controls:** SKU/barcode identifiers, unit cost, weight and customs data, per-product inventory tracking, backorders, sales-channel flags, printable SKU/barcode/price labels, low-stock alerts and CSV inventory export.
- **Refunds & returns:** full or partial refunds (card refunds go through Stripe), return requests with an approval workflow, per-product return windows or final sale, and seller clawbacks when a refund lands after a payout.
- **Draft orders:** admins can build an order on a customer's behalf (phone order, wholesale PO, invoice request) without reserving stock or counting revenue, then convert it through the normal checkout path.
- **Consignments & labels:** orders split into per-seller parcels with status, carrier, tracking and a printable PDF shipping label shown on the admin order page.
- **Abandoned checkouts:** open checkouts are tracked in **Admin → Abandoned checkouts** with a potential-value total, dismiss, and a manual reminder email (only to customers who opted in).
- **Cart reminder sequence:** an hourly job sends a multi-step abandoned-cart email cadence (default 1 h, 24 h, 72 h; configurable) to opted-in customers, with an optional coupon on the final step. Converted or empty carts stop the sequence.
- **Pre-orders & balance payments:** deposit/balance tracking, customer balance payment page, reminder emails and a staff "mark balance paid" action.
- **Quotes:** price-on-request enquiries, admin offers, signed accept/decline links and quote history.
- **Point of sale:** in-store POS with barcode/SKU lookup, product grid, optional customer, cash/card/transfer, tax, stock decrement and printable receipt. POS sales live in a separate in-store ledger, not the online order flow.
- **Riders & dispatch:** delivery rider applications, approval, delivery zones, a dispatch board, rider portal and cash-on-delivery collection tracking.
- **Order risk:** automatic risk scoring on new orders (velocity, account age, shared address, high value; the scoring model also has a failed-payment rule), configurable medium/high/hold thresholds, a **Risk review** queue with approve/hold/cancel decisions, and held orders.
- **Shipping:** rates by destination country with free-shipping thresholds, service tiers with delivery days, and carrier selection (UPS, FedEx, USPS, DHL, Royal Mail) with tracking links in emails and order pages.
- **Invoices & receipts:** PDF invoices, 80 mm POS receipts and parcel stickers, with configurable header/footer/accent colour; invoice details use `STORE_NAME`, `STORE_ADDRESS` and `STORE_TAX_ID`.
- **Documents & SEO:** `sitemap.xml`, `robots.txt`, Open Graph and Twitter card tags, server-rendered product metadata with schema.org structured data, and a Meta product feed at `/feed/meta`.
- **Redirects:** a public lookup endpoint (`/api/redirect`) and admin-management API (`/api/admin/redirects`) for moving old paths to new ones. (API only; there is no admin screen yet.)
- **Transactional email:** order confirmation, shipped (with tracking), delivered, cancelled, refund, payment-failed and return updates; sends are logged in `email_log` and a mail outage never fails an order. Failed order emails are rebuilt, retried by housekeeping (after 15 min, 30 min, 1 h, ... up to 5 tries), and visible with a **Resend** button in **Admin → Activity → Email**.
- **Notifications:** a per-event matrix for email, SMS (Twilio) and in-app staff notices in **Admin → Notifications**, plus in-app notices for new orders and staff actions.

### Marketplace & sellers
- **Multi-seller marketplace:** sellers apply through a configurable onboarding form, get approved, manage their own storefront (logo, banner, tagline, shipping and returns information), products, orders, returns, coupons and messages.
- **Seller dashboard (`/seller`):** dashboard, orders, products (add/edit/duplicate, CSV import up to 200 products), messages, returns, earnings, reports (date range + CSV), coupons, boosts, AI assistant, reviews, plan, access, team and profile.
- **Seller plans & subscriptions:** vendor plans (commission %, monthly fee, product/staff limits, trial days) with Stripe Billing subscriptions, self-service plan switching, billing portal and cancellation, plus admin assignment. Past-due/cancelled plans can read and ship but cannot create or change catalogue, staff, storefront or coupons.
- **Seller capabilities & access requests:** section-level capabilities (catalogue, orders, discounts, POS, storefront, staff, inbox, payouts, boosts, analytics, AI Studio) can be switched off; owners request access and admins approve/reject.
- **Seller team & activity:** owners add staff with per-section permissions and position; staff see only allowed sections, and their successful writes are recorded in a recent-activity log. Plan staff limits apply.
- **Seller coupons:** a seller can create percentage coupons for their own products (minimum spend, cap, use limit, end date). The discount applies to that seller's items only and comes out of their earnings; admin coupons are unchanged.
- **Seller boosts:** sellers pay a daily rate ($1–$4, 1–30 days) from available earnings to sponsor a product on the home page with a "Sponsored" label and impression/click counters.
- **Seller earnings & settlements:** seller balance from paid/delivered orders minus refunds, payouts, boosts and clawbacks; settlement runs group matured earnings for payment (optionally via Stripe Connect), with automatic draft runs every `SETTLEMENT_SCHEDULE_DAYS` days when configured.
- **Seller messaging:** shoppers can message a seller from a product page or the seller's store (about a product or one of their own orders). Sellers answer from **Seller → Messages**, admins can read every conversation and step in from **Admin → Seller chats**, and each new message is emailed to the other side. Messaging needs a confirmed email and is rate-limited. Pictures can be attached (uploaded here only).
- **Seller storefront extras:** their own shipping fee and free-shipping threshold (each seller's goods are charged and judged separately; sellers without their own fee travel at the store's rate), seller terms accepted when applying, and seller reports for any date range with CSV download.
- **Support staff:** a `support` role (`npm run make-admin -- email --support`, or "Make support staff" on a customer's page) that can handle orders, returns, customers, conversations, reviews, read-only lookups and POS (when granted), but not money, catalogue, content, sellers, settings or accounts.

### Admin & back office
- **Admin Panel (`/admin`):** role-based admin access re-checked against the database on every request; every admin write is recorded in `admin_audit_log`.
- **Dashboard:** revenue, orders by status, low stock, top sellers and notifications.
- **Orders:** orders, draft orders, POS, pre-orders, quotes, abandoned checkouts, returns, risk review, invoices/receipts, order editing, consignments, shipping labels, seller parcels.
- **Delivery:** dispatch, riders and delivery zones, shipping rates/services.
- **Products:** products & stock, product editor with images, colours, sizes, specs, pre-order, price-on-request, variant presets, inventory locations/transfers, categories, brands, collections.
- **Customers:** customers, messages, review moderation and public review replies, seller chats.
- **Finance:** finance overview (revenue, COGS, expenses, profit), payments, expenses, tax rates by country/region/class, currencies, settlements, seller payouts/clawbacks and invoices.
- **Marketing:** coupons, gift cards, Deal of the Day, banners, campaigns, email campaigns, blog, newsletter, affiliates, loyalty, search insights, traffic analytics and social inbox.
- **Marketplace:** sellers and seller detail (plan, capabilities, payouts, onboarding answers), vendor plans, seller onboarding steps, access requests.
- **Store:** settings, team/staff permissions and POS access, integrations (API keys + webhooks), notifications, AI Studio and activity/email log.
- **Admin team:** add existing accounts as support staff with department, per-section permissions, POS access and active/paused state; removing a staff account reverts their role and signs out their sessions.

### Growth, marketing & analytics
- **Affiliates:** applications, `?aff=` attribution, click tracking, first-order conversions, delivery/payment approval, admin and affiliate dashboards, commission settings and payouts.
- **Refer-and-earn:** `?ref=` attribution at sign-up, first-qualifying-order rewards for both sides, idempotent store-credit ledger, automatic credit at checkout (capped by `STORE_CREDIT_MAX_PERCENT`), credit returned on cancel/full refund, customer referral page and admin settings.
- **Loyalty:** earn points on paid/delivered orders, automatic redemption above a minimum, tiers (Silver/Gold/Platinum thresholds), expiry, refund/cancel reversal, customer `/loyalty` page and **Admin → Loyalty**.
- **Campaigns & banners:** scheduled home-page banners with placement, priority, start/end windows, admin CRUD and a dismissible storefront strip.
- **Email campaigns:** compose a campaign, pick an audience (everyone / customers / newsletter only / opted-in only), prepare recipients, send a test, send in batches, resume/cancel and inspect per-recipient status. Unsubscribe links are signed.
- **Newsletter:** double opt-in by default (`NEWSLETTER_DOUBLE_OPT_IN`), confirmation flow, welcome email, one-click unsubscribe and admin subscriber list.
- **Storefront analytics:** first-party, consent-gated page-view beacon (no cookies) with daily visitors/sessions, top pages, sources, countries and devices in **Admin → Traffic**; yearly pruning.
- **Analytics pixels:** consent-gated GA4, GTM, Meta, TikTok and Plausible tags configured in **Admin → Settings** (`GA4_ID`, `GTM_ID`, `META_PIXEL_ID`, `TIKTOK_PIXEL_ID`, `PLAUSIBLE_DOMAIN`).
- **Search insights:** logged searches including zero-result terms in **Admin → Search insights** (7/30/90 days).
- **Blog:** shareable articles, with admin CRUD and public article pages.

### Integrations & AI
- **Integration API (`/api/v1`):** scoped API keys created in **Admin → Integrations** (`Authorization: Bearer sk_...`). Endpoints: `GET /api/v1/me`, `GET /api/v1/orders`, `GET /api/v1/orders/:id`, `GET /api/v1/products`, `GET /api/v1/products/:id`, `GET /api/v1/inventory`, `PUT /api/v1/inventory/:productid`. Scopes: `orders:read`, `orders:write`, `products:read`, `products:write`, `customers:read`, `inventory:read`, `inventory:write` (or `*`).
- **API docs:** `GET /api/docs` (HTML viewer) and `GET /api/openapi.json` (OpenAPI 3.0.3).
- **Outbound webhooks:** endpoints created in **Admin → Integrations** receive events (`order.created`, `order.paid`, `order.fulfilled`, `order.cancelled`, `order.refunded`, `order.return_requested`, `order.edited`, `product.created`, `product.updated`, `product.deleted`, `inventory.updated`, `customer.created`). Deliveries are signed with `X-Webhook-Signature: sha256=<HMAC-SHA256 of raw body>`, retried with backoff, logged with a "send test" and "deliver due now" action, and protected against private/loopback URLs and DNS rebinding.
- **Storefront AI assistant:** a chat widget (shown when an AI key is configured) answers catalogue questions with read-only tools: product search for everyone, and the signed-in shopper's own cart and orders. It cannot change orders, carts, coupons or payments. Calls are rate-limited per visitor and capped daily by `AI_CHAT_DAILY_LIMIT`.
- **AI Studio & seller AI assistant:** admin and seller copy/SEO generators for product descriptions, titles, SEO meta descriptions and campaign banner text. Supports OpenAI, Anthropic (Claude) or Google Gemini via `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` and `AI_PROVIDER` / `AI_MODEL` or per-provider model overrides. Leave every key empty to switch AI features off.
- **Social inbox:** inbound Telegram + Meta (Messenger, Instagram, WhatsApp) webhooks stored in a unified inbox with handled state. Replies can be sent from **Admin → Social inbox** for Telegram, Messenger, Instagram and WhatsApp when the channel tokens are configured. Meta webhooks verify `X-Hub-Signature-256` when `META_APP_SECRET` is set.
- **SMS notifications:** Twilio adapter (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`), controlled by the notification matrix.
- **Health, readiness & metrics:** `/health` (liveness), `/ready` (database + config checks), and `/metrics` protected by `METRICS_TOKEN` (or the API secret).
- **Files & images:** local storage in `UPLOAD_DIR` or Amazon S3 (and S3-compatible MinIO, Cloudflare R2, DigitalOcean Spaces) via `S3_*`; an uploads-to-S3 migration script. Image uploads are limited to 5 MB and seller-onboarding documents (PDF) to 10 MB; `DISABLE_UPLOADS=true` switches uploads off everywhere.

### Quality
- **Database migrations:** numbered SQL migrations in `Server/migrations/` (current latest: `070_audit_fixes.sql`; the sequence has no `033`). The server applies them automatically on start unless `AUTO_MIGRATE=false`.
- **Tests:** ~720 server integration test cases across 58 files against a real Postgres (with signed Stripe webhooks and optional Redis), and ~130 real-browser Playwright tests across 19 spec files (including visual snapshots).
- **CI:** server typecheck, build and tests; client typecheck and production build; end-to-end Playwright run; `npm audit` for both packages.
- **Security headers:** CSP with a per-request nonce, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, and `noindex`/`no-store` on admin and account pages.

### Supporting Pages
- **Category Specific Pages & Subcategory Lists**
- **Company Blog**
- **Interactive Contact Page**
- **Service Offerings Overview**
- **Legal/Policy Documents:** Terms & Conditions, Privacy Policy, Refund & Cancellation Policy.
- **FAQ, Brands, Collections, Wishlist, Compare, Track Order, Refer & Earn, Rewards, Affiliate, Become a Rider, Sell with us.**

---

## Installation & Local Development

### 1. Clone the repository
```sh
git clone https://github.com/HarmanPreet-Singh-XYT/E-Commerce.git
cd E-Commerce
```

### 2. Install Server Dependencies
```sh
cd Server
npm install
```

### 3. Install Client Dependencies
```sh
cd ../Client
npm install
```

### 4. Setup Local Databases
1. Create a PostgreSQL database named `ecommerce` (PostgreSQL 16+; Docker Compose uses PostgreSQL 17).
2. Restore the schema and seed data. `ecommerce.sql` is a binary `pg_dump` archive with migrations through `071_demo_account.sql` already applied, so it needs `pg_restore` (not `psql -f`):
   ```sh
   pg_restore -U postgres -d ecommerce --no-owner --no-privileges ecommerce.sql
   ```
3. Migrations in `Server/migrations/` bring that baseline up to date. The server applies them automatically when it starts (set `AUTO_MIGRATE=false` to disable), or run them yourself:
   ```sh
   cd Server && npm run migrate
   ```
   Migrations also grandfather existing customers as email-verified; accounts created afterwards must confirm their email before ordering.

   Prefer a single plain-SQL file? `ecommerce.current.sql` is the same database with migrations through `071_demo_account.sql` already applied, so it can be loaded directly with `psql -U postgres -d ecommerce -f ecommerce.current.sql`. Any newer migration is applied automatically on server start (or with `npm run migrate`).

   **Before going live:** the seed data contains a demo customer account (`demo@demo.com`). In production it is switched off at startup unless `KEEP_DEMO_ACCOUNT=true`, but you should delete it (Admin → Customers, or `DELETE FROM users WHERE email = 'demo@demo.com'` if it has no orders) so no well-known login exists on your store.

### 5. Running in Development
Start the Backend Express Server:
```sh
cd Server
npm run dev
```

Start the Frontend Next.js Dev Server:
```sh
cd Client
npm run dev
```

Optional: set `REDIS_URL` when running more than one server instance so rate limits are shared (if Redis is down the server falls back to its own memory).

---

## Environment Configuration

Create a `.env` file inside both `/Client` and `/Server` directories based on the templates below. The full, commented templates live in `Client/.env.example` and `Server/.env.example`; the snippets below cover the core settings.

### Client Environment Variables (`Client/.env`)
```env
BACKEND_URL=http://localhost:3500
API_SECRET=your_shared_api_secret

# Public client-side keys (baked in at build time)
NEXT_PUBLIC_FRONTEND_GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_your_stripe_publishable_key
NEXT_PUBLIC_DOMAIN=http://localhost:3000

# Public storefront display (optional, must match the API)
NEXT_PUBLIC_CURRENCY=USD
NEXT_PUBLIC_LOCALE=en-US
NEXT_PUBLIC_DELIVERY_DAYS=5

# Store identity (optional)
NEXT_PUBLIC_STORE_NAME=H-Commerce
NEXT_PUBLIC_COMPANY_NAME=
NEXT_PUBLIC_SUPPORT_EMAIL=
NEXT_PUBLIC_SUPPORT_PHONE=
NEXT_PUBLIC_COMPANY_ADDRESS=
NEXT_PUBLIC_SOCIAL_FACEBOOK=
NEXT_PUBLIC_SOCIAL_INSTAGRAM=
NEXT_PUBLIC_SOCIAL_TWITTER=
NEXT_PUBLIC_SOCIAL_LINKEDIN=
```

### Server Environment Variables (`Server/.env`)
```env
# Where uploaded product, banner and blog images are stored (default ./uploads). Use a persistent volume in production.
# UPLOAD_DIR=./uploads

# Database Connections
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASS=your_database_password
DB_NAME=ecommerce

# Application Config
PORT=3500
FRONTEND_SERVER_ORIGIN=http://localhost:3000
JWT_ENCRYPTION_KEY=your_jwt_encryption_key
API_SECRET=your_shared_api_secret

# SMTP Email Delivery
SMTP_HOST=smtp.gmail.com
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_smtp_app_password
SMTP_SENDERNAME="Your Store Name"
SMTP_SUPPORT=support@yourdomain.com

# Stripe & Google OAuth Secrets
STRIPE_SECRET_KEY=sk_test_your_stripe_secret_key
STRIPE_WEBHOOK_SECRET=whsec_your_webhook_signing_secret
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_google_client_secret
```

Admin-editable settings saved in the database (from **Admin → Settings**) win over environment variables, which win over built-in defaults. See `Server/.env.example` for all optional settings, including:
- **Commerce:** `SHIPPING_FLAT`, `FREE_SHIPPING_THRESHOLD`, `COD_FEE`, `TAX_RATE_PERCENT`, `TAX_RATE_REDUCED_PERCENT`, `RETURN_WINDOW_DAYS`, `LOW_STOCK_THRESHOLD`, `DELIVERY_DAYS`, `COMMISSION_PERCENT`, `CURRENCY`, `LOCALE`, `NEWSLETTER_DOUBLE_OPT_IN`, `VENDOR_REGISTRATION_OPEN`, `VENDOR_REQUIRE_PLAN`.
- **Growth & risk:** `AFFILIATE_COMMISSION_PERCENT`, `AFFILIATE_COOKIE_DAYS`, `REFERRAL_REWARD_CREDIT`, `REFERRAL_FRIEND_CREDIT`, `REFERRAL_MIN_ORDER`, `STORE_CREDIT_MAX_PERCENT`, `RISK_MEDIUM_THRESHOLD`, `RISK_HIGH_THRESHOLD`, `RISK_HOLD_THRESHOLD`, `SETTLEMENT_SCHEDULE_DAYS`.
- **Storefront:** `MAINTENANCE_MODE`, `ANNOUNCEMENT_TEXT`, `ANNOUNCEMENT_LINK`, `ANNOUNCEMENT_ACTIVE`, `GA4_ID`, `GTM_ID`, `META_PIXEL_ID`, `TIKTOK_PIXEL_ID`, `PLAUSIBLE_DOMAIN`.
- **Invoices & reminders:** `STORE_NAME`, `STORE_ADDRESS`, `STORE_TAX_ID`, `CART_REMINDERS`, `AUTO_MIGRATE`.
- **Storage:** `UPLOAD_DIR`, `DISABLE_UPLOADS`, `UPLOAD_STORAGE`, `S3_BUCKET`, `S3_REGION`, `S3_PREFIX`, `S3_PUBLIC_URL`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`.
- **Integrations:** `REDIS_URL`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `AI_PROVIDER`, `AI_MODEL` (+ per-provider models), `AI_CHAT_DAILY_LIMIT`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `META_APP_SECRET`, `META_WEBHOOK_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_TOKEN`, `META_PHONE_NUMBER_ID`, `STRIPE_AUTOMATIC_TAX`, `FX_AUTO_REFRESH`, `FX_RATES_URL`, `FX_MARKUP_PERCENT`.
- **Operations:** `NODE_ENV`, `DEMO_MODE`, `KEEP_DEMO_ACCOUNT`, `ALERT_WEBHOOK_URL`, `TRUST_PROXY`, `LOG_LEVEL`, `METRICS_TOKEN`, `BOT_PROTECTION`, `BOT_MIN_SECONDS`, `RATE_LIMIT_PER_SECOND`, `AUTH_RATE_LIMIT_PER_MINUTE`, `SHIPPING_FLAT`, `SMTP_PORT`, `SMTP_SECURE`.

Set `NEXT_PUBLIC_DOMAIN` so links in emails (verification, cart reminders, order tracking) point at your storefront.

**Runtime:** Node 24, PostgreSQL 16+, Next.js 16, React 19, Tailwind 4, TypeScript 7.

---

## Security Model

- The browser never talks to the API. The Next.js server calls it with a shared `API_SECRET` **and** the customer's session token (httpOnly cookie). The API decides who is acting from that token alone: a `userID` in a request body or URL is only accepted if it is the token owner's.
- Sessions are revocable (`token_version`): a password change or reset signs out everything else.
- **Bot protection:** sign-up, contact and seller-application forms have a hidden trap field and a signed token that must be at least 2 seconds old (and under 2 hours), so simple scripts are turned away without a CAPTCHA. `BOT_PROTECTION=off` disables it; `BOT_MIN_SECONDS` changes the minimum.
- **Two-step sign-in:** TOTP authenticator apps with single-use codes, encrypted secrets and ten recovery codes; an admin can reset it for a locked-out account.
- **Several servers:** set `REDIS_URL` so login, coupon, upload and request limits are counted across all copies. Without it each copy counts for itself; if Redis goes down the server falls back to its own memory rather than failing requests.
- On start-up the server checks its configuration. With `NODE_ENV=production` (set in `docker-compose.yml`) it refuses to start if `JWT_ENCRYPTION_KEY` (32+ characters), `API_SECRET` (24+) or `DB_PASS` are missing, left as the `your_...` examples, or the default `postgres`. Missing Stripe or SMTP settings only produce a warning in the log.
- Admin access is a database role checked on every request, and every admin write is recorded in `admin_audit_log`. Support staff can be limited to a subset of admin screens and POS; deactivating staff signs them out.
- Rate limits are per IP **and** per account/coupon/email for the things attackers guess. The visitor IP is forwarded by the Next server (`x-client-ip`) and trusted only on requests that carry the API secret.
- **Integration credentials:** API keys are hashed at rest, shown once, scope-limited and can expire. Outbound webhooks are signed with HMAC-SHA256 over the raw body, retried with backoff, and blocked from loopback/private/link-local addresses (including at DNS-connect time).
- **Order risk checks:** new orders are scored for velocity, payment failures, account age, shared addresses and high value; high scores can hold an order for review (never auto-cancel).
- **Backups:** the database is the only irreplaceable state (plus `UPLOAD_DIR`/S3 for pictures). With Docker Compose the `backup` service dumps the database and the uploads volume every `BACKUP_INTERVAL_HOURS` (default 6) into the `backups` volume, checks each dump can be read back, keeps the newest 14, and posts to `ALERT_WEBHOOK_URL` if a run fails. **That volume is on the same host**, so set `BACKUP_COPY_CMD` to ship every file elsewhere (for example `aws s3 cp "$1" s3://my-bucket/backups/`; the command runs once per file with the path as `$1`). Otherwise run `Server/scripts/backup.sh` on a schedule. Restore with `pg_restore -d <new db> --no-owner backup.dump` (verified against a scratch database) and `tar -xzf uploads-*.tar.gz -C <uploads dir>`. Migrations only go forward, so take a dump before every upgrade.
- **Alerts:** set `ALERT_WEBHOOK_URL` (Slack, Discord or any JSON webhook taking `{text}`) to be told about server errors, unhandled rejections and crashes (the same message at most every 5 minutes). Also point an uptime monitor at `/health` and a readiness probe at `/ready`.
- **Demo account:** in production the seed `demo@demo.com` login is switched off at start-up unless `KEEP_DEMO_ACCOUNT=true`.
- **Several servers:** migrations and the hourly housekeeping job take a Postgres advisory lock, so only one instance runs them at a time.
- **Metrics:** `/metrics` needs `Authorization: Bearer $METRICS_TOKEN` (or the API secret). `/health` and `/ready` are open and reveal no internals.
- **Deployment notes:** put the Next.js server behind a proxy/load balancer that overwrites `X-Forwarded-For`; keep the API on a private network reachable only from it; set `TRUST_PROXY` only for proxies you run; serve over HTTPS (the session cookie is `secure` in production).
- **Headers & CSP:** a per-request nonce-based Content-Security-Policy plus baseline security headers; admin and account pages are `no-store` and `noindex`.
- Known and accepted: none of the dependencies has an open advisory (`npm audit` is clean for both packages and runs in CI).

---

## Stripe Webhooks

The webhook endpoint is `POST /api/webhooks/stripe`. It does not use the shared `API_SECRET` (Stripe can't send it); it authenticates by verifying Stripe's signature instead.

```sh
# Local development: forward events and copy the printed whsec_... into STRIPE_WEBHOOK_SECRET
stripe listen --forward-to localhost:3500/api/webhooks/stripe
```

In production, add an endpoint in the Stripe Dashboard for these events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`. For seller-plan subscriptions, also enable `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.

---

## Integration API & Webhooks

- **API keys** are created in **Admin → Integrations** and scoped to `orders:read`, `orders:write`, `products:read`, `products:write`, `customers:read`, `inventory:read`, `inventory:write` (or `*`). Send them as `Authorization: Bearer sk_...`.
- **Read the docs** at `/api/docs` (HTML viewer; requires the shared API secret) or `/api/openapi.json` (public OpenAPI 3.0.3 document).
- **Webhooks** are configured in **Admin → Integrations** too. Each delivery carries `X-Webhook-Id`, `X-Webhook-Event`, `X-Webhook-Attempt` and `X-Webhook-Signature: sha256=<HMAC-SHA256 of the raw body>`. Delivery is at-least-once, retried with backoff, and can be tested from the admin screen.
- **Meta product feed:** `GET /feed/meta` returns an RSS 2.0 product catalog for Meta Commerce.

---

## Images and Social Previews

Photos uploaded by admins and sellers (products, banners, blog) are checked by their real contents, turned upright, shrunk to at most 2000px, converted to WebP and stripped of camera metadata such as GPS location. The server also makes 400px and 800px copies (pages load the smallest copy that is sharp enough) and a 1200x630 crop used when a page is shared on Facebook, X, WhatsApp and similar. Pictures pasted as links from other sites are used as they are. Animated GIFs are flattened to their first frame.

**Turning uploads off.** Set `DISABLE_UPLOADS=true` on the server to switch off file uploads everywhere: the "Upload image" buttons disappear, the upload endpoints answer 403, and admins and sellers can only paste image links. Pictures that were already uploaded keep being served, and nothing else changes.

**Where pictures are kept.** By default in `UPLOAD_DIR` on the server, which must be a persistent volume (see `docker-compose.yml`). To use Amazon S3 instead, set `UPLOAD_STORAGE=s3` and `S3_BUCKET` (plus `S3_REGION` and the usual AWS credentials, or an IAM role when running on AWS); the server reports which store it is using when it starts. The bucket can stay private: pictures are read through the API, or set `S3_PUBLIC_URL` to a CloudFront address and browsers will fetch them straight from the CDN. The IAM user or role needs `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:ListBucket` on the bucket. S3-compatible services (MinIO, Cloudflare R2, DigitalOcean Spaces) work with `S3_ENDPOINT` (and `S3_FORCE_PATH_STYLE=true` for MinIO). Pictures already saved locally can be copied across without downtime: `cd Server && S3_BUCKET=my-bucket npm run uploads:to-s3` (add `-- --dry-run` to preview). The database stores the same `/uploads/<id>.webp` references either way, so switching needs no database change.

Product, blog, seller-store and home pages carry Open Graph and Twitter card tags, plus schema.org structured data (price, availability, rating and brand for products), and are listed in `sitemap.xml`.

---

## Admin Panel

1. Sign up as a normal user, then promote that account:
   ```sh
   cd Server && npm run make-admin -- you@example.com        # add --support for support staff, --revoke to undo
   ```
2. Open `/admin`. Non-admins see an "Admins only" page; anonymous visitors are sent to sign in.
3. Add support staff either from **Admin → Team** (with section permissions and POS access) or with `--support` above.

### Public demo mode

To let visitors tour the admin panel on a public deployment, set `DEMO_MODE=true` in the server environment (Docker Compose passes it through) and restart the API. The sign-in page then shows **Sign in as demo account**, which needs no password.

- The demo account sees the whole admin area, and the seller portal of one approved shop.
- Every change is refused by the API, not just hidden in the UI. The exceptions are the demo account's own cart and wishlist.
- Emails, phone numbers, addresses and gift card codes are masked, and customer exports, invoices and delivery labels are blocked.
- Names, order totals, finance figures and message text are still visible, so run a public demo on sample data only.
- Unset the variable and restart to end every demo session.

Your real admin account is unaffected: give it a strong, unique password and turn on two-step sign-in.

---

## Testing

```sh
# Server: typecheck + integration tests against a real Postgres
cd Server
npm run test:db     # throwaway Postgres in Docker on port 55432 with the schema restored (npm run test:db -- down to remove)
npm run typecheck
npm test            # refuses to run unless DB_NAME ends in _test; defaults to localhost:55432 postgres/test/ecommerce_test

# The test suite applies migrations automatically and can use a real Redis for distributed rate-limit tests when TEST_REDIS_URL is set.

# End to end: boots the API + Next.js client and drives them in a real browser
(cd e2e && npm ci && npx playwright install chromium)
DB_PORT=55432 DB_PASS=test ./scripts/e2e.sh
```

Stripe's network calls are faked in the server tests, but webhook signatures are verified by the real Stripe library. CI runs typecheck and build for both packages, the server test suite with Postgres + Redis, the Playwright suite, and `npm audit`. Current suite size: 58 server test files (~720 test cases) and 19 Playwright spec files (~130 tests).

---

## Getting Started with Docker

Dockerfiles are located in `/Client` and `/Server`. To maintain elite security practices, **sensitive production credentials are NEVER baked into the images**; they are passed securely at runtime. Both images use Node 24 Alpine; the server runs as a non-root user and has a `/health` check.

### 1. Build the Images
To build the backend (Server) image:
```sh
cd Server
docker build -t harmanpreet27/ecommerce-backend .
```

To build the frontend (Client) image, pass public `NEXT_PUBLIC_` variables as build-time arguments (they will be statically compiled into the client assets):
```sh
cd Client
docker build \
  --build-arg NEXT_PUBLIC_FRONTEND_GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com \
  --build-arg NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_your_stripe_publishable_key \
  --build-arg NEXT_PUBLIC_DOMAIN=https://yourstore.com \
  --build-arg NEXT_PUBLIC_STORE_NAME="Your Store" \
  -t harmanpreet27/ecommerce-client .
```

### 2. Run the Containers Individually
Run the Backend (Server):
```sh
docker run -d -p 3500:3500 \
  --name ecommerce-backend \
  -v ecommerce-uploads:/app/uploads -e UPLOAD_DIR=/app/uploads \
  -e FRONTEND_SERVER_ORIGIN=http://localhost:3000 \
  -e DB_USER=postgres \
  -e DB_PASS=your_db_pass \
  -e DB_HOST=your_db_host \
  -e DB_PORT=5432 \
  -e DB_NAME=ecommerce \
  -e SMTP_USER=your_smtp_user \
  -e SMTP_PASS=your_smtp_pass \
  -e SMTP_HOST=smtp.gmail.com \
  -e SMTP_SENDERNAME="Your Store" \
  -e SMTP_SUPPORT=support@yourdomain.com \
  -e JWT_ENCRYPTION_KEY=your_jwt_encryption_key \
  -e API_SECRET=your_shared_api_secret \
  -e GOOGLE_CLIENT_ID=your_google_client_id \
  -e GOOGLE_CLIENT_SECRET=your_google_client_secret \
  -e STRIPE_SECRET_KEY=sk_test_your_stripe_secret_key \
  -e STRIPE_WEBHOOK_SECRET=whsec_your_webhook_signing_secret \
  harmanpreet27/ecommerce-backend
```

Run the Frontend (Client) at Runtime:
```sh
docker run -d -p 3000:3000 \
  --name ecommerce-client \
  -e BACKEND_URL=http://your-backend-url:3500 \
  -e API_SECRET=your_shared_api_secret \
  harmanpreet27/ecommerce-client
```

---

## Running Together with Docker Compose (Recommended)

1. Navigate to the root directory where `docker-compose.yml` is defined.
2. Ensure you have defined a root-level `.env` file containing all variables (use `Server/.env.example` and `Client/.env.example` as references; secrets are never baked into images). It needs the Server settings (database, secrets, SMTP, Stripe, Google OAuth, optional integrations), the public Client build args (`NEXT_PUBLIC_*`) plus `BACKEND_URL`, and the backup settings `BACKUP_INTERVAL_HOURS` / `BACKUP_COPY_CMD`. The Compose backend always runs with `NODE_ENV=production`.
3. Start the entire container network (Postgres 17 with automated healthchecks, the API bound to `127.0.0.1:3500`, the storefront on port 3000, and the scheduled backup service):
   ```sh
   docker compose up --build -d
   ```
4. Restore the initial database inside the running Postgres container:
   ```sh
   docker exec -i $(docker compose ps -q db) pg_restore -U postgres -d ecommerce --no-owner --no-privileges < ecommerce.sql
   ```

The `backup` service dumps the database and uploads volume every `BACKUP_INTERVAL_HOURS` (default 6) into the `backups` volume and keeps the newest 14 dumps. Set `BACKUP_COPY_CMD` to copy each file off the host (see Security Model above).

---

## Contributing & License

We welcome contributions! Please fork the repository and submit a pull request. See `CONTRIBUTING.md` for the workflow and test commands. This project is licensed under the MIT License. See the `LICENSE` file for details.

### Contact & Support
For questions, feedback, or support requests, reach out to: **harmanpreetsingh@programmer.net**
