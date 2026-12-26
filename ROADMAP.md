# Build Roadmap — Open Items

Status after Phase 5. Phases 1–5 are implemented; this file tracks what is deliberately left for later.

## Phase 3 — remaining

- ~~Scheduled settlement runs~~ **Done**: `SETTLEMENT_SCHEDULE_DAYS` / admin setting creates a draft run every N days; 0 keeps it manual.
- ~~Seller `ai_studio`~~ **Done**: seller AI copy helper, gated on an AI key (OpenAI, Anthropic or Gemini), alongside admin AI Studio and a storefront assistant widget. The storefront assistant uses read-only tools: catalogue search for everyone, plus the signed-in shopper's own cart and orders.
- ~~Onboarding uploads~~ **Done**: images up to 5 MB and PDFs up to 10 MB; PDFs are served as attachments and validated by their bytes.
- **Subscription tax** is opt-in via `STRIPE_AUTOMATIC_TAX=on` and requires Stripe Tax registrations/address collection. It is off by default.

## Phase 4 — growth (complete)

- ~~4.1 Affiliates~~ **Done**: applications, `?aff=` attribution, click tracking, first-order conversions, delivery/payment approval, admin and affiliate dashboards, payouts.
- ~~4.2 Refer-and-earn~~ **Done**: `?ref=` attribution at sign-up, first-qualifying-order rewards for both sides, idempotent store-credit ledger, automatic credit at checkout, credit returned on cancel/full refund, customer referral page, admin settings.
- ~~4.3 Loyalty~~ **Done**: earn on paid/delivered orders, automatic redemption above the minimum, tiers, expiry, refund/cancel reversal, customer and admin pages.
- ~~4.4 Boosts~~ **Done**: seller campaigns with $1–$4 daily rates, cost charged from available earnings, home-page ranking with Sponsored labels, impression/click counters, seller page.
- ~~4.5 Campaigns~~ **Done**: scheduled home-page banners with placement, priority, start/end windows, admin CRUD and dismissible storefront strip.

## Phase 5 — operations & integrations (key-gated)

- ~~5.1 Riders~~ **Done**: applications, approval, rider portal, delivery zones, dispatch board, cash-on-delivery collection tracking.
- ~~5.2 POS~~ **Done**: barcode/SKU lookup, product grid, cart, optional customer, cash/card/transfer, tax, stock decrement, printable receipt, support `pos_access`. Sales live in a separate in-store ledger, not the online order flow.
- ~~5.3 AI Studio~~ **Done**: admin copy/SEO generator gated on `OPENAI_API_KEY`, with a clear "not configured" state. No storefront sales-agent chat widget yet.
- ~~5.4 Notifications~~ **Done**: email/SMS/in-app event matrix, staff in-app notices, Twilio adapter gated on `TWILIO_*`.
- ~~5.5 Social inbox~~ **Done**: inbound Telegram + Meta webhooks stored in a unified inbox with handled state. Outbound replies still happen in the channel's own app; outbound API sending is not implemented.
- ~~5.6 Traffic analytics~~ **Done**: consent-gated first-party page-view beacon (no cookies), daily visitors/sessions, top pages, sources, countries, devices, admin Traffic dashboard, yearly pruning.
- ~~5.7 Pixels, feed, maintenance~~ **Done**: consent-gated GA4/GTM/Meta/TikTok/Plausible tags, `/feed/meta` catalog, maintenance mode with admin bypass.

## Phase 5 caveats

- Meta webhooks verify `X-Hub-Signature-256` when `META_APP_SECRET` is set, and can also require a secret URL. Telegram uses its path secret.
- SMS requires Twilio credentials. AI requires an OpenAI key. Social replies require `TELEGRAM_BOT_TOKEN` / `META_PAGE_TOKEN`; without them the inbox shows a clear disabled state.
- POS uses the aggregate stock count, not per-colour/size variants, and keeps its sales in a separate in-store ledger rather than creating an online order.

## Verification

- Full Playwright suite run against the test stack: **130 passed, 11 skipped (visual snapshots), 0 failed** (7.1m).
- Server: typecheck clean, 606 passing / 1 skipped. Client: typecheck and production build clean.
- Final full Playwright rerun after the last feature batch: **130 passed, 11 skipped, 0 failed**.
- Fixed during the run: duplicate accessible names for consignment vs. fulfilment carrier/tracking fields.

## Intentional design notes

- Shipping is always repriced on the server; the browser sends a service id, never an amount.
- Guest order lookup returns a generic failure, is rate-limited, and only matches guest orders.
- Quote acceptance uses POST on a confirmation page so link scanners cannot auto-accept.
- Seller plans: paid switches stay on the old plan until Stripe confirms; cancellation keeps access until the paid period ends.
- Past-due/cancelled seller plans can read and ship, but cannot create or change catalogue, staff, storefront or coupons.
