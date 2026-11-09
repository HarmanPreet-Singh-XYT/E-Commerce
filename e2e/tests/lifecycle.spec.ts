import { createHash } from 'crypto';
import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');
let admin: TestUser;

test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => {
  await db.query(`DELETE FROM categories WHERE name LIKE 'E2E %'`);
  await cleanup();
});

test.describe('email confirmation', () => {
  test('an unconfirmed customer is told why they cannot order; the link then unlocks it', async ({ page, context }) => {
    const user = await seedUser('customer', true, false);
    const product = await seedProduct();
    await loginAs(context, user);

    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(alert(page)).toContainText(/confirm your email/i);

    await page.goto('/account-settings');
    await expect(page.getByText('Please confirm your email address.')).toBeVisible();

    // Stand-in for clicking the emailed link: plant a token whose hash we know.
    const token = `e2e-${Date.now()}-${'x'.repeat(30)}`;
    await db.query(`UPDATE users SET email_verify_hash = $2, email_verify_expires = now() + interval '1 hour' WHERE userid = $1`,
      [user.userid, createHash('sha256').update(token).digest('hex')]);
    await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
    await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();

    await page.goto('/account-settings');
    await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
    await expect(page.getByText('Please confirm your email address.')).toHaveCount(0);

    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
  });

  test('a used or bogus link says so instead of pretending to work', async ({ page }) => {
    await page.goto('/verify-email?token=definitely-not-a-real-token-0000000');
    await expect(page.getByRole('heading', { name: /This link isn.t valid/  })).toBeVisible();
    await page.goto('/verify-email');
    await expect(page.getByRole('heading', { name: /This link isn.t valid/  })).toBeVisible();
  });

  test('"send a new link" works and is rate-limited politely', async ({ page, context }) => {
    const user = await seedUser('customer', true, false);
    await loginAs(context, user);
    await page.goto('/account-settings');
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Send a new link' }).click();
      await expect(page.getByText('We sent you a new confirmation link.')).toBeVisible();
      await page.reload();
    }
    await page.getByRole('button', { name: 'Send a new link' }).click();
    await expect(alert(page)).toContainText(/too many requests/i);
  });
});

test.describe('my data', () => {
  test('download everything I have as JSON', async ({ page, context }) => {
    const user = await seedUser('customer');
    const product = await seedProduct();
    await placeCodOrder(user, product);
    await loginAs(context, user);
    await page.goto('/account-settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
    expect(download.suggestedFilename()).toBe('my-data.json');
    const data = JSON.parse(fs.readFileSync(await download.path() as string, 'utf8'));
    expect(data.profile.email).toBe(user.email);
    expect(data.profile).not.toHaveProperty('password');
    expect(data.orders).toHaveLength(1);
    expect(data.addresses).toHaveLength(1);
  });

  test('delete my account: wrong password is refused, right password erases me and signs me out', async ({ page, context }) => {
    const user = await seedUser('customer');
    await loginAs(context, user);
    await page.goto('/account-settings');
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await page.getByLabel('Enter your password to confirm').fill('not-my-password');
    await page.getByRole('button', { name: 'Permanently delete' }).click();
    await expect(alert(page)).toContainText(/password is incorrect/i);
    expect((await db.query(`SELECT deleted_at FROM users WHERE userid = $1`, [user.userid])).rows[0].deleted_at).toBeNull();

    await page.getByLabel('Enter your password to confirm').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: 'Permanently delete' }).click();
    await expect(page).toHaveURL(/signed-out/);
    const row = (await db.query(`SELECT email, username, deleted_at FROM users WHERE userid = $1`, [user.userid])).rows[0];
    expect(row.deleted_at).not.toBeNull();
    expect(row.email).toBe(`deleted-${user.userid}@deleted.invalid`);
    expect((await api('/api/user/addresses', {}, { token: user.token })).status).toBe(401);
    expect((await context.cookies()).some(c => c.name === 'sessionhold')).toBe(false);
  });

  test('refuses to delete while an order is still on its way, and explains why', async ({ page, context }) => {
    const user = await seedUser('customer');
    await placeCodOrder(user, await seedProduct());
    await loginAs(context, user);
    await page.goto('/account-settings');
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await page.getByLabel('Enter your password to confirm').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: 'Permanently delete' }).click();
    await expect(alert(page)).toContainText(/still being fulfilled/i);
    expect((await db.query(`SELECT deleted_at FROM users WHERE userid = $1`, [user.userid])).rows[0].deleted_at).toBeNull();
  });
});

test.describe('admin: archive and categories', () => {
  test('archiving removes a product from the store and restoring brings it back', async ({ page, context }) => {
    const product = await seedProduct();
    await loginAs(context, admin);
    await page.goto('/admin/products');
    await page.getByLabel('Search products').fill(product.title);
    await page.getByRole('button', { name: 'Search' }).click();
    const row = page.getByRole('row').filter({ hasText: product.title });
    page.once('dialog', d => d.accept());
    await row.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByRole('status')).toContainText('archived');
    await expect(page.getByRole('row').filter({ hasText: product.title })).toHaveCount(0);

    const shop = await context.newPage();
    // The page streams (app/loading.tsx), so its HTTP status is already 200 by the time the product is known missing.
    // Search engines are told to drop it with noindex instead, and the SEO lookup itself is a real 404.
    await shop.goto(`/product/${product.productid}`);
    await expect(shop).toHaveTitle(/not found/i);
    await expect(shop.locator('meta[name=robots]').first()).toHaveAttribute('content', /noindex/);
    expect((await api(`/api/seo/product/${product.productid}`)).status).toBe(404);

    await page.getByLabel('Show archived').check();
    const archived = page.getByRole('row').filter({ hasText: product.title });
    await archived.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByRole('status')).toContainText('restored');
    expect((await api(`/api/seo/product/${product.productid}`)).status).toBe(200);
  });

  test('add, rename and delete a category; one with products cannot be deleted', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/categories');
    const name = `E2E Cat ${Date.now().toString(36)}`;
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Section').fill('electronics');
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByRole('status')).toContainText(`Category ${name} created`);

    const renamed = `${name} B`;
    const input = page.getByLabel(`Name of ${name}`);
    await input.fill(renamed);
    await page.getByRole('row').filter({ has: page.getByLabel(`Name of ${name}`) }).getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByRole('status')).toContainText('Renamed');
    const cat = (await db.query(`SELECT categoryid FROM categories WHERE name = $1`, [renamed])).rows[0];
    expect(cat).toBeTruthy();

    const p = await seedProduct();
    await db.query(`UPDATE products SET categoryid = $2 WHERE productid = $1`, [p.productid, cat.categoryid]);
    await page.reload();
    page.once('dialog', d => d.accept());
    await page.getByRole('row').filter({ has: page.getByLabel(`Name of ${renamed}`) }).getByRole('button', { name: 'Delete' }).click();
    await expect(alert(page)).toContainText(/still has 1 product/);

    await db.query(`UPDATE products SET categoryid = NULL WHERE productid = $1`, [p.productid]);
    page.once('dialog', d => d.accept());
    await page.getByRole('row').filter({ has: page.getByLabel(`Name of ${renamed}`) }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('status')).toContainText('deleted');
    expect((await adminApi(admin, '/categories')).data.categories.some((c: any) => c.name === renamed)).toBe(false);
  });
});

test.describe('carrier tracking', () => {
  test('admin ships with a carrier; the customer gets a working tracking link', async ({ page, context }) => {
    const customer = await seedUser('customer');
    const orderid = await placeCodOrder(customer, await seedProduct());
    await loginAs(context, admin);
    await page.goto(`/admin/orders/${orderid}`);
    await page.getByLabel('Carrier').selectOption('UPS');
    await page.getByLabel('Tracking number').fill('1Z999AA10123456784');
    await page.getByRole('button', { name: 'Mark shipped' }).click();
    await expect(page.getByRole('status')).toHaveText('Order marked Shipped');
    await expect(page.getByText('Tracking (UPS)')).toBeVisible();

    const mine = await context.browser()!.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
    await loginAs(mine, customer);
    const view = await mine.newPage();
    await view.goto(`/order-detail/${orderid}`);
    const link = view.getByRole('link', { name: 'Track with UPS' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', 'https://www.ups.com/track?tracknum=1Z999AA10123456784');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await mine.close();
  });
});
