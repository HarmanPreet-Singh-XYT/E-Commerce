import { createHmac } from 'crypto';
import { expect, test, type Page } from '@playwright/test';
import { adminApi, cleanup, db, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

// Same key scripts/e2e.sh starts the API with; lets the test mint the link that would arrive by email.
const trackToken = (orderid: number, key = process.env.E2E_JWT_KEY ?? 'e2e-jwt-key') => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ oid: orderid, purpose: 'track', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
};

let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => { await cleanup(); });

const fill = async (page: Page, email: string) => {
  await page.getByLabel('Full name').fill('Gina Guest');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Confirm email').fill(email);
  await page.getByLabel('Phone (10 digits)').fill('9876543210');
  await page.getByLabel('Address', { exact: true }).fill('1 Guest Road');
  await page.getByLabel('City').fill('Townsville');
  await page.getByLabel('State').fill('TS');
  await page.getByLabel('Country').fill('India');
  await page.getByLabel('Postal code').fill('123456');
};

test.describe('guest checkout', () => {
  test('a logged-out visitor buys without an account, then follows the order from a link', async ({ page }) => {
    const product = await seedProduct({ price: 70, stock: 4 });
    const email = `guest${Date.now()}@example.com`;
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await expect(page).toHaveURL(/\/guest-checkout\//);
    await expect(page.getByRole('heading', { name: 'Checkout as a guest' })).toBeVisible();

    await fill(page, email);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(page).toHaveURL(/\/checkout\//);

    await page.getByLabel('Payment on delivery').check();
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('$90.00'); // 70 + 5 + 15
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());

    const row = (await db.query(`SELECT o.contact_email, o.totalamount, u.is_guest, u.email FROM orders o JOIN users u USING (userid) WHERE o.orderid = $1`, [orderid])).rows[0];
    expect(row).toMatchObject({ contact_email: email, is_guest: true });
    expect(row.email).toMatch(/@guest\.invalid$/);
    expect(Number(row.totalamount)).toBe(90);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [product.productid])).rows[0].stock).toBe(3);

    // The emailed link, in a fresh browser with no session at all.
    const fresh = await page.context().browser()!.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
    const view = await fresh.newPage();
    await view.goto(`/track/${trackToken(orderid)}`);
    await expect(view.getByRole('heading', { name: 'Confirmed' })).toBeVisible();
    await expect(view.getByText(`Order #${orderid}`)).toBeVisible();
    await expect(view.getByText('shipping to Townsville, India')).toBeVisible();
    await expect(view.getByText('$90.00')).toBeVisible();
    await expect(view.locator('body')).not.toContainText('1 Guest Road');
    await expect(view.locator('body')).not.toContainText(email);

    await adminApi(admin, `/orders/${orderid}/status`, { status: 'Shipped', trackingnumber: 'TRK-GUEST-42' }, 'PATCH');
    await view.reload();
    await expect(view.getByRole('heading', { name: 'Shipped' })).toBeVisible();
    await expect(view.getByText('TRK-GUEST-42')).toBeVisible();
    await fresh.close();
  });

  test('mismatched emails block the form before anything is created', async ({ page }) => {
    const product = await seedProduct();
    await page.goto(`/guest-checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await fill(page, `guest${Date.now()}b@example.com`);
    await page.getByLabel('Confirm email').fill('someone.else@example.com');
    await expect(alert(page)).toContainText(/emails don.t match/i);
    await expect(page.getByRole('button', { name: 'Continue to payment' })).toBeDisabled();
  });

  test('server-side validation errors are shown, not swallowed', async ({ page }) => {
    const product = await seedProduct();
    await page.goto(`/guest-checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await fill(page, `guest${Date.now()}c@example.com`);
    // The browser's own pattern would stop "123"; bypass it to prove the server refuses too.
    await page.locator('form').evaluate(f => f.setAttribute('novalidate', ''));
    await page.getByLabel('Phone (10 digits)').fill('abc');
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(alert(page)).toContainText(/check your details/i);
    await expect(page).toHaveURL(/\/guest-checkout\//);
  });

  test('tracking links that are tampered with or signed with the wrong key show "not found"', async ({ page }) => {
    await page.goto(`/track/${trackToken(1, 'attacker-key')}`);
    await expect(page.getByRole('heading', { name: /couldn.t find that order/i })).toBeVisible();
    await page.goto('/track/not-a-token');
    await expect(page.getByRole('heading', { name: /couldn.t find that order/i })).toBeVisible();
  });

  test('track and guest pages are kept out of search results', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /track/');
    expect(robots).toContain('Disallow: /guest-checkout/');
  });
});
