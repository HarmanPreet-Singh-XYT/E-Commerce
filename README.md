# Full-Stack E-Commerce Platform

Welcome to the repository for our full-stack E-Commerce platform built using the modern **PERN Stack** (PostgreSQL, Express 5, React 19, Node.js) and powered by **Next.js 15**. This project delivers a high-performance, responsive online shopping experience with secure transaction processing, dynamic product catalogs, and custom analytics algorithms.

![Desktop](/website-demo-image/desktop.png)
![Mobile](/website-demo-image/mobile.png)
![Showcase1](/website-demo-image/1.png)
![Showcase2](/website-demo-image/2.png)

---

## Key Features

### E-Commerce Capabilities
- **Next-Gen Tech Stack:** Fully upgraded to **Next.js 15 (standalone output)**, **React 19**, and **Express 5**.
- **Dynamic Catalog Organization:** Fully manageable Categories & Subcategories.
- **Product Options:** Color/size variant configuration with interactive previews and dynamic routing.
- **Unified Checkout Options:** 
  - **Online Payment:** Integrated with Stripe (using Elements) for highly secure client-side transactions.
  - **Payment on Delivery:** Built-in checkout flow with custom processing fee calculations.
- **Secure Server-to-Server API Auth:** Centralized server communication via a shared `API_SECRET` rather than legacy high-overhead client-side token generation.
- **Advanced Search & Filtering:** Dynamic sorting, pricing range filters, and rating filters on category and search views.
- **User Dashboard & Order Tracking:** Interactive checkout tracking, transaction status, history, and detail pages.
- **Active Review & Rating Engine:** Auto-recalculates average ratings, updates product metrics, and feeds homepage product selection algorithms dynamically.

### Operations & Back Office
- **Admin Panel (`/admin`):** dashboard (revenue, orders by status, low stock, top sellers), order management, product price/stock editing, returns queue, and coupon management. Access is role-based and re-checked against the database on every request.
- **Order Lifecycle:** Confirmed → Processing → Shipped → Delivered, plus Cancelled / Failed / Refunded, with a full status history and tracking numbers. Customers can cancel before shipping and request returns after delivery.
- **Payments done properly:** Stripe is the source of truth. Orders are created from a server-side snapshot of the PaymentIntent (the browser can't claim a payment succeeded), a signature-verified webhook confirms/fails payments and syncs refunds, and everything is idempotent.
- **Inventory:** stock is decremented atomically inside the checkout transaction (no overselling under concurrency) and restored on cancellation, failed payment or received return.
- **Refunds & Returns:** full or partial refunds (card refunds go through Stripe), return requests with an approval workflow.
- **Coupons, Shipping & Tax:** percentage coupons (caps, minimums, usage limits, per-customer single use, free shipping), configurable flat shipping, free-shipping threshold, COD fee and tax rate. One pricing function computes quotes, charges and stored totals so they can't disagree.
- **Gift cards:** admins issue cards (generated, unambiguous codes); customers apply one at checkout. It pays what it can, the rest goes to card or cash on delivery, and a card that covers everything completes the order without a payment step. The balance is taken atomically with the order (two checkouts can't spend the same money) and put back exactly once on cancellation, failed payment or full refund.
- **Storefront essentials:** product listings with sorting and pagination, "Sold out" / "Only N left" states, blog with shareable article URLs, FAQ, 404/error/loading pages, per-page titles, addresses for any country, wishlist-to-cart, a one-click unsubscribe from promotional email, and admin tools to edit products after creation (images, colours, sizes), see customers and the contact inbox, and export orders/customers/products as CSV.
- **Store identity:** set `NEXT_PUBLIC_STORE_NAME`, `NEXT_PUBLIC_COMPANY_NAME`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE`, `NEXT_PUBLIC_COMPANY_ADDRESS` (pipe-separated lines) and `NEXT_PUBLIC_SOCIAL_*`; unset details are left out rather than faked. These are compiled in at build time.
- **Transactional Email:** order confirmation, shipped (with tracking), delivered, cancelled, refund, payment-failed and return updates; sends are logged in `email_log` and a mail outage never fails an order.
- **Guest checkout & guest cart:** logged-out visitors can build a multi-item cart (kept in their browser, per colour/size, surviving reloads) and check out without an account. Each guest gets an isolated 2-hour session, the receipt goes to their email with a signed link to track the order, and no guest session can ever see another customer's data. If the visitor signs in instead, their cart is merged into their account.
- **Accounts & privacy:** email confirmation before ordering, password changes need the current password, a reset signs out every session, and customers can download all their data or delete their account (orders are kept, anonymised, for accounting).
- **Catalogue management:** admin UI to add products, archive/restore them (hidden from the store, order history kept) and manage categories.
- **Size, colour and combination stock:** a size, a colour, or one colour + size pairing (for example red in size M) can carry its own count on top of the product's stock. Leave it empty and that option is not counted separately. Checkout takes from every count that applies, cancellations and returns give them all back, and a sold-out size, colour or pairing is greyed out on the product page as the shopper chooses. Admins and sellers set the counts in the product editor, including a colour-by-size grid.
- **Brands and collections:** admins create brands and hand-picked collections (**Admin → Brands / Collections**) and put products in them. Shoppers browse `/brands`, `/brands/name` and `/collections/name`, filter any product list by brand, and the product page links to its brand. Sorting, filters (price, rating, in stock, brand) and the page number are kept in the address, so a filtered list can be shared.
- **Returns and tax per product:** a product can have its own return window or be final sale (the product page says which, and a seller's money is released after that product's own window). Products also carry a tax class (standard, reduced, zero-rated), priced by `TAX_RATE_PERCENT` and `TAX_RATE_REDUCED_PERCENT`; a coupon lowers each class's tax by its share.
- **Email that retries:** a failed order email keeps what it needs to be rebuilt and is retried by the housekeeping job (after 15 min, 30 min, 1 h, ... up to 5 tries). **Admin → Activity → Email** shows the tries and has a **Resend** button.
- **Search help:** the header search suggests products while typing; every results search is logged, and **Admin → Search insights** lists what shoppers searched for and did not find.
- **Newsletter and dark mode:** a sign-up box in the footer (single opt-in, welcome email, one-click unsubscribe; **Admin → Newsletter** lists subscribers) and a light/dark switch on every page that remembers the choice (system setting by default).
- **Parcels in the admin order page:** an order with items from several sellers lists each parcel with its sender, status and tracking.
- **Seller storefront:** sellers add a logo, banner picture, tagline and shipping and returns information, shown on their public store page and used for its social preview.
- **More for shoppers:** price, rating and in-stock filters on search and category lists, "You may also like" on product pages, a read-only link to share a wishlist (and switch it off again), a cookie banner that holds back analytics until the visitor agrees, and a seller rating on store pages.
- **More for sellers:** their own shipping fee and free-shipping threshold (each seller's goods are charged and judged separately; sellers without their own fee travel at the store's rate), duplicate a product, import up to 200 products from CSV, a sales report for any date range with a CSV download, low-stock emails, and seller terms accepted when applying.
- **Multiple currencies:** prices, discounts, seller earnings and payouts stay in the store's own currency (`CURRENCY`). In **Admin → Currencies** you switch on the others you want (the rates that ship are rough starting points: set them, or enable `FX_AUTO_REFRESH`) and a currency picker appears in the shop. A shopper sees every price converted, and **card payments are charged in their currency** (Stripe converts and settles to you); cash on delivery is collected in it too. The rate used is saved with each order, so the order page, invoice and email keep showing what the customer paid and **refunds go back in the same currency**, computed from the original charge so rounding never leaves a cent behind. A conversion markup (Admin → Settings) covers the card network's cost. Visitors are shown the currency their browser language suggests when the store offers it, and their own choice is remembered. Admin and seller screens always show the store currency. In another currency every row of a checkout, cart or order is shared out in whole cents so the rows add up exactly to the total that is charged (no more "a cent out"). A gift card is worth a fixed amount of the store currency and is shown that way ("$50.00"), with the converted amount as a hint. The free-shipping banner reads the store's real free-shipping setting and converts it; with no offer it disappears.
- **Two-step sign-in:** any customer, seller or admin can turn on authenticator-app codes (Google Authenticator, 1Password, Authy...) in Account settings: scan a QR code, confirm one code, keep ten single-use recovery codes. Sign-in then asks for a code after the password; a code works once, secrets are encrypted at rest, and Google sign-in is refused for such accounts (use the password and code). An admin can switch it off for someone who lost their phone and codes.
- **Saved cards and wallets:** at card checkout, Stripe's payment form lets a signed-in customer save their card and offers it again next time. Cards are kept by Stripe (we keep only the Stripe customer id) and can be removed under Account settings; erasing the account deletes the Stripe customer. Apple Pay and Google Pay appear in the same form once they are switched on in the Stripe dashboard (they need HTTPS and a verified domain).
- **Seller coupons:** a seller can create percentage coupons for their own products (minimum spend, cap, use limit, end date). The discount applies to that seller's items only and comes out of their earnings; admin coupons are unchanged.
- **Support staff:** a `support` role (`npm run make-admin -- email --support`, or "Make support staff" on a customer's page) that can handle orders, returns, customers and conversations but not money, catalogue, content, sellers, settings or accounts.
- **Messages:** pictures can be attached (uploaded here only); shoppers can message a seller from a product page or the seller's store (about a product or one of their own orders). Sellers answer from **Seller → Messages**, admins can read every conversation and step in from **Admin → Seller chats**, and each new message is emailed to the other side. Messaging needs a confirmed email and is rate-limited.
- **Shipping:** rates by destination country with free-shipping thresholds, plus carrier selection (UPS, FedEx, USPS, DHL, Royal Mail) with tracking links in emails and order pages.
- **Documents & SEO:** PDF invoices, sitemap.xml, robots.txt, and server-rendered product metadata with schema.org structured data.
- **Marketing:** abandoned-cart reminders to customers who opted in (one email per cart state).
- **Store currency:** `CURRENCY`/`LOCALE` set the base currency used for accounting, payouts, emails and invoices (see Multiple currencies above).
- **Quality:** database migrations, about 740 server integration tests (real Postgres, signed Stripe webhooks), about 130 real-browser end-to-end tests, and CI.

### Supporting Pages
- **Category Specific Pages & Subcategory Lists**
- **Company Blog**
- **Interactive Contact Page**
- **Service Offerings Overview**
- **Legal/Policy Documents:** Terms & Conditions, Privacy Policy, Refund & Cancellation Policy.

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
1. Create a PostgreSQL database named `ecommerce`.
2. Restore the initial schema and seed data. `ecommerce.sql` is a binary `pg_dump` archive, so it needs `pg_restore` (not `psql -f`):
   ```sh
   pg_restore -U postgres -d ecommerce --no-owner --no-privileges ecommerce.sql
   ```
3. Migrations in `Server/migrations/` bring that baseline up to date. The server applies them automatically when it starts (set `AUTO_MIGRATE=false` to disable), or run them yourself:
   ```sh
   cd Server && npm run migrate
   ```
   Migrations also grandfather existing customers as email-verified; accounts created afterwards must confirm their email before ordering.

   Prefer a single plain-SQL file? `ecommerce.current.sql` is the same database with every migration (001 to 069) already applied, so it can be loaded directly with `psql -U postgres -d ecommerce -f ecommerce.current.sql` and needs no migration step.

   **Before going live:** the seed data contains a demo customer account (`demo@demo.com`). Delete it (Admin → Customers, or `DELETE FROM users WHERE email = 'demo@demo.com'` if it has no orders) so no well-known login exists on your store.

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

---

## Environment Configuration

Create a `.env` file inside both `/Client` and `/Server` directories based on the templates below.

### Client Environment Variables (`Client/.env`)
```env
BACKEND_URL=http://localhost:3500
API_SECRET=your_shared_api_secret

# Public client-side keys (Baked in at build time)
NEXT_PUBLIC_FRONTEND_GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_your_stripe_publishable_key
NEXT_PUBLIC_DOMAIN=http://localhost:3000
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

See `Server/.env.example` for the optional settings (`SHIPPING_FLAT`, `FREE_SHIPPING_THRESHOLD`, `COD_FEE`, `TAX_RATE_PERCENT`, `CURRENCY`, `LOCALE`, `STORE_NAME`/`STORE_ADDRESS`/`STORE_TAX_ID` for invoices, `CART_REMINDERS`, `TRUST_PROXY`, ...). Set `NEXT_PUBLIC_DOMAIN` so links in emails point at your storefront.

**Runtime:** Node 24, PostgreSQL 16+, Next.js 16, React 19, Tailwind 4, TypeScript 7.

---

## Security Model

- The browser never talks to the API. The Next.js server calls it with a shared `API_SECRET` **and** the customer's session token (httpOnly cookie). The API decides who is acting from that token alone: a `userID` in a request body or URL is only accepted if it is the token owner's.
- Sessions are revocable (`token_version`): a password change or reset signs out everything else.
- **Bot protection:** sign-up, contact and seller-application forms have a hidden trap field and a signed token that must be at least 2 seconds old (and under 2 hours), so simple scripts are turned away without a CAPTCHA. `BOT_PROTECTION=off` disables it; `BOT_MIN_SECONDS` changes the minimum.
- **Several servers:** set `REDIS_URL` so login, coupon, upload and request limits are counted across all copies. Without it each copy counts for itself; if Redis goes down the server falls back to its own memory rather than failing requests.
- On start-up the server checks its configuration. With `NODE_ENV=production` (set in `docker-compose.yml`) it refuses to start if `JWT_ENCRYPTION_KEY` (32+ characters), `API_SECRET` (24+) or `DB_PASS` are missing, left as the `your_...` examples, or the default `postgres`. Missing Stripe or SMTP settings only produce a warning in the log.
- Admin access is a database role checked on every request, and every admin write is recorded in `admin_audit_log`.
- Rate limits are per IP **and** per account/coupon/email for the things attackers guess. The visitor IP is forwarded by the Next server (`x-client-ip`) and trusted only on requests that carry the API secret.
- **Backups:** the database is the only irreplaceable state (plus `UPLOAD_DIR`/S3 for pictures). With Docker Compose the `backup` service dumps the database and the uploads volume every `BACKUP_INTERVAL_HOURS` (default 6) into the `backups` volume, checks each dump can be read back, keeps the newest 14, and posts to `ALERT_WEBHOOK_URL` if a run fails. **That volume is on the same host**, so set `BACKUP_COPY_CMD` to ship every file elsewhere (for example `aws s3 cp "$1" s3://my-bucket/backups/`; the command runs once per file with the path as `$1`). Otherwise run `Server/scripts/backup.sh` on a schedule. Restore with `pg_restore -d <new db> --no-owner backup.dump` (verified against a scratch database) and `tar -xzf uploads-*.tar.gz -C <uploads dir>`. Migrations only go forward, so take a dump before every upgrade.
- **Alerts:** set `ALERT_WEBHOOK_URL` (Slack, Discord or any JSON webhook taking `{text}`) to be told about server errors, unhandled rejections and crashes (the same message at most every 5 minutes). Also point an uptime monitor at `/health`.
- **Demo account:** in production the seed `demo@demo.com` login is switched off at start-up unless `KEEP_DEMO_ACCOUNT=true`.
- **Several servers:** migrations and the hourly housekeeping job take a Postgres advisory lock, so only one instance runs them at a time.
- **Metrics:** `/metrics` needs `Authorization: Bearer $METRICS_TOKEN` (or the API secret). `/health` and `/ready` are open and reveal no internals.
- **Deployment notes:** put the Next.js server behind a proxy/load balancer that overwrites `X-Forwarded-For`; keep the API on a private network reachable only from it; set `TRUST_PROXY` only for proxies you run; serve over HTTPS (the session cookie is `secure` in production).
- Known and accepted: none of the dependencies has an open advisory (`npm audit` is clean for both packages and runs in CI).

## Stripe Webhooks

The webhook endpoint is `POST /api/webhooks/stripe`. It does not use the shared `API_SECRET` (Stripe can't send it); it authenticates by verifying Stripe's signature instead.

```sh
# Local development: forward events and copy the printed whsec_... into STRIPE_WEBHOOK_SECRET
stripe listen --forward-to localhost:3500/api/webhooks/stripe
```

In production, add an endpoint in the Stripe Dashboard for these events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`.

---

## Images and Social Previews

Photos uploaded by admins and sellers (products, banners, blog) are checked by their real contents, turned upright, shrunk to at most 2000px, converted to WebP and stripped of camera metadata such as GPS location. The server also makes 400px and 800px copies (pages load the smallest copy that is sharp enough) and a 1200x630 crop used when a page is shared on Facebook, X, WhatsApp and similar. Pictures pasted as links from other sites are used as they are. Animated GIFs are flattened to their first frame.

**Turning uploads off.** Set `DISABLE_UPLOADS=true` on the server to switch off file uploads everywhere: the "Upload image" buttons disappear, the upload endpoints answer 403, and admins and sellers can only paste image links. Pictures that were already uploaded keep being served, and nothing else changes.

**Where pictures are kept.** By default in `UPLOAD_DIR` on the server, which must be a persistent volume (see `docker-compose.yml`). To use Amazon S3 instead, set `S3_BUCKET` (plus `S3_REGION` and the usual AWS credentials, or an IAM role when running on AWS); the server reports which store it is using when it starts. The bucket can stay private: pictures are read through the API, or set `S3_PUBLIC_URL` to a CloudFront address and browsers will fetch them straight from the CDN. The IAM user or role needs `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:ListBucket` on the bucket. S3-compatible services (MinIO, Cloudflare R2, DigitalOcean Spaces) work with `S3_ENDPOINT` (and `S3_FORCE_PATH_STYLE=true` for MinIO). Pictures already saved locally can be copied across without downtime: `cd Server && S3_BUCKET=my-bucket npm run uploads:to-s3` (add `-- --dry-run` to preview). The database stores the same `/uploads/<id>.webp` references either way, so switching needs no database change.

Product, blog, seller-store and home pages carry Open Graph and Twitter card tags, plus schema.org structured data (price, availability, rating and brand for products), and are listed in `sitemap.xml`.

---

## Admin Panel

1. Sign up as a normal user, then promote that account:
   ```sh
   cd Server && npm run make-admin -- you@example.com        # add --revoke to undo
   ```
2. Open `/admin`. Non-admins see an "Admins only" page; anonymous visitors are sent to sign in.

---

## Testing

```sh
# Server: typecheck + integration tests against a real Postgres
cd Server
npm run test:db     # throwaway Postgres in Docker with the schema restored (npm run test:db -- down to remove)
npm test            # refuses to run unless DB_NAME ends in _test

# End to end: boots the API + Next.js client and drives them in a real browser
(cd e2e && npm ci && npx playwright install chromium)
DB_PORT=55432 DB_PASS=test ./scripts/e2e.sh
```

Stripe's network calls are faked in the server tests, but webhook signatures are verified by the real Stripe library.

---

## Getting Started with Docker

Dockerfiles are located in `/Client` and `/Server`. To maintain elite security practices, **sensitive production credentials are NEVER baked into the images**; they are passed securely at runtime.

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
2. Ensure you have defined a root-level `.env` file containing all variables.
3. Start the entire container network (including Postgres database service with automated healthchecks):
   ```sh
   docker compose up --build -d
   ```
4. Restore the initial database inside the running Postgres container:
   ```sh
   docker exec -i $(docker compose ps -q db) pg_restore -U postgres -d ecommerce --no-owner --no-privileges < ecommerce.sql
   ```

---

## Contributing & License

We welcome contributions! Please fork the repository and submit a pull request. This project is licensed under the MIT License. See the `LICENSE` file for details.

### Contact & Support
For questions, feedback, or support requests, reach out to: **harmanpreetsingh@programmer.net**
