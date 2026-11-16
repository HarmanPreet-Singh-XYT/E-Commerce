import express, { Request, Response } from 'express';
import { hasValidSecret } from '../middleware/header_auth';
import { WEBHOOK_EVENTS } from '../lib/webhooks';
import { ALL_SCOPES } from '../lib/apiKeys';

/**
 * A machine-readable description of the integration API.
 *
 * The endpoints existed but nothing described them, so an integrator had to read the
 * source. This is a hand-written OpenAPI 3 document rather than generated: the API surface
 * is small and stable, and a generated one would need annotations throughout the route files.
 *
 * Served without auth — API documentation is not sensitive, and a developer needs it before
 * they have a key.
 */
const router = express.Router();

const document = {
  openapi: '3.0.3',
  info: {
    title: 'Store integration API',
    version: '1.0.0',
    description: [
      'Read orders, products and stock, and update stock, from another system.',
      '',
      'Authenticate with an API key: `Authorization: Bearer sk_...`. Keys are scoped, so a key',
      'with `orders:read` can read orders and nothing else. Create and revoke keys in',
      'Admin → Integrations.',
      '',
      'Order events can also be pushed to you. Add a webhook endpoint in Admin → Integrations',
      'and verify each request with the signing secret shown when you create it: the',
      '`X-Webhook-Signature` header is `sha256=` plus an HMAC-SHA256 of the raw body.',
    ].join('\n'),
  },
  servers: [{ url: '/api', description: 'This store' }],
  security: [{ bearerKey: [] }],
  components: {
    securitySchemes: {
      bearerKey: { type: 'http', scheme: 'bearer', description: 'An API key created in Admin → Integrations.' },
    },
    schemas: {
      Order: {
        type: 'object',
        properties: {
          orderid: { type: 'integer' },
          order_code: { type: 'string', nullable: true, description: 'A short human reference, e.g. a 4-letter code.' },
          orderstatus: { type: 'string', enum: ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Failed', 'Refunded'] },
          totalamount: { type: 'number' },
          subtotal: { type: 'number' },
          discount_amount: { type: 'number' },
          tax_amount: { type: 'number' },
          coupon_code: { type: 'string', nullable: true },
          createdat: { type: 'string', format: 'date-time' },
          customer_email: { type: 'string' },
          paymentmethod: { type: 'string', nullable: true },
          paymentstatus: { type: 'string', nullable: true },
          currency: { type: 'string', nullable: true },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                productid: { type: 'integer' }, title: { type: 'string' }, quantity: { type: 'integer' },
                unit_price: { type: 'number' }, sku: { type: 'string', nullable: true },
                fulfilment_status: { type: 'string', nullable: true },
              },
            },
          },
        },
      },
      Product: {
        type: 'object',
        properties: {
          productid: { type: 'integer' }, title: { type: 'string' }, sku: { type: 'string', nullable: true },
          price: { type: 'number' }, discount: { type: 'number' }, stock: { type: 'integer' },
          tax_class: { type: 'string', enum: ['standard', 'reduced', 'zero', 'exempt'] },
          track_inventory: { type: 'boolean' }, allow_backorder: { type: 'boolean' },
          updatedat: { type: 'string', format: 'date-time' },
        },
      },
      Error: { type: 'object', properties: { error: { type: 'string' } } },
    },
    parameters: {
      limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
      since: { name: 'since', in: 'query', description: 'Only records changed at or after this time.', schema: { type: 'string', format: 'date-time' } },
    },
  },
  paths: {
    '/v1/me': {
      get: {
        summary: 'Which scopes this key has',
        responses: { 200: { description: 'The scopes', content: { 'application/json': { schema: { type: 'object', properties: { scopes: { type: 'array', items: { type: 'string' } }, api: { type: 'string' } } } } } }, 401: { description: 'Invalid key' } },
      },
    },
    '/v1/orders': {
      get: {
        summary: 'List orders, newest first',
        description: 'Requires the `orders:read` scope. Use `since` to pick up only what is new.',
        parameters: [{ $ref: '#/components/parameters/limit' }, { $ref: '#/components/parameters/since' }],
        responses: {
          200: { description: 'The orders', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Order' } }, next_since: { type: 'string', format: 'date-time', nullable: true } } } } } },
          401: { description: 'Missing or invalid key', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          403: { description: 'The key lacks the orders:read scope' },
        },
      },
    },
    '/v1/orders/{id}': {
      get: {
        summary: 'One order with its line items',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'The order', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } }, 404: { description: 'No such order' } },
      },
    },
    '/v1/products': {
      get: {
        summary: 'List products',
        description: 'Requires the `products:read` scope. Archived products are never returned.',
        parameters: [{ $ref: '#/components/parameters/limit' }, { $ref: '#/components/parameters/since' }],
        responses: { 200: { description: 'The products', content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Product' } } } } } } } },
      },
    },
    '/v1/products/{id}': {
      get: {
        summary: 'One product with variants and images',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'The product' }, 404: { description: 'No such product' } },
      },
    },
    '/v1/inventory': {
      get: {
        summary: 'Stock per product and per location',
        description: 'Requires the `inventory:read` scope.',
        parameters: [{ $ref: '#/components/parameters/limit' }],
        responses: { 200: { description: 'Stock levels' } },
      },
    },
    '/v1/inventory/{productid}': {
      put: {
        summary: 'Set the stock count for a product',
        description: 'Requires the `inventory:write` scope. The count can never go below zero.',
        parameters: [{ name: 'productid', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['stock'], properties: { stock: { type: 'integer', minimum: 0 } } } } } },
        responses: { 200: { description: 'The new count' }, 404: { description: 'No such product' } },
      },
    },
  },
  'x-webhook-events': WEBHOOK_EVENTS,
  'x-api-scopes': ALL_SCOPES,
};

router.get('/openapi.json', (_req: Request, res: Response) => {
  res.set('Cache-Control', 'public, max-age=300').json(document);
});

/** A tiny HTML viewer, so the document can be read without a separate tool. Admin-only. */
router.get('/docs', (req: Request, res: Response) => {
  // The docs are only mildly sensitive, but they describe the admin surface too, so the
  // HTML viewer stays behind the shared secret while the JSON stays open to integrators.
  if (!hasValidSecret(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.type('html').send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Store integration API</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:820px;margin:2rem auto;padding:0 1rem;color:#111;line-height:1.6}
  h1{font-size:1.6rem;margin-bottom:.25rem} h2{margin-top:2rem;border-bottom:1px solid #e5e7eb;padding-bottom:.25rem}
  code,pre{background:#f6f7f9;border-radius:5px;padding:.15rem .35rem;font-size:.9em}
  pre{padding:.75rem;overflow-x:auto} .m{color:#0b7285;font-weight:600} .path{font-family:ui-monospace,monospace;font-weight:600}
  .scope{display:inline-block;background:#eef2ff;color:#3730a3;border-radius:999px;padding:.1rem .5rem;font-size:.78rem;margin-right:.3rem}
</style></head><body>
<h1>Store integration API</h1>
<p>Base URL: <code>/api</code> · Version 1 · <a href="/api/openapi.json">openapi.json</a></p>
<p>Authenticate every request with <code>Authorization: Bearer sk_…</code>. Create keys in <strong>Admin → Integrations</strong>.</p>
<h2>Endpoints</h2>
<ul>
  <li><span class="m">GET</span> <span class="path">/api/v1/me</span> — which scopes this key has</li>
  <li><span class="m">GET</span> <span class="path">/api/v1/orders</span> — list orders <span class="scope">orders:read</span></li>
  <li><span class="m">GET</span> <span class="path">/api/v1/orders/{id}</span> — one order <span class="scope">orders:read</span></li>
  <li><span class="m">GET</span> <span class="path">/api/v1/products</span> — list products <span class="scope">products:read</span></li>
  <li><span class="m">GET</span> <span class="path">/api/v1/products/{id}</span> — one product <span class="scope">products:read</span></li>
  <li><span class="m">GET</span> <span class="path">/api/v1/inventory</span> — stock per location <span class="scope">inventory:read</span></li>
  <li><span class="m">PUT</span> <span class="path">/api/v1/inventory/{productid}</span> — set stock <span class="scope">inventory:write</span></li>
</ul>
<h2>Webhooks</h2>
<p>The store POSTs a JSON body to your endpoint and signs it:</p>
<pre>X-Webhook-Event: order.created
X-Webhook-Id: evt_…
X-Webhook-Signature: sha256=&lt;HMAC-SHA256 of the raw body, keyed with your signing secret&gt;</pre>
<p>Recompute the signature from the <em>raw</em> body and compare before trusting the payload. Delivery is at-least-once, so de-duplicate on <code>X-Webhook-Id</code>.</p>
<h2>Events</h2>
<p>${WEBHOOK_EVENTS.map(e => `<code>${e}</code>`).join(' ')}</p>
<h2>Scopes</h2>
<p>${ALL_SCOPES.map(s => `<code>${s}</code>`).join(' ')} <code>*</code> (everything)</p>
</body></html>`);
});

export default router;
