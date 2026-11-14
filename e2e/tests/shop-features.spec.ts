import { expect, test } from '@playwright/test';
import { adminApi, cleanup, db, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => {
  await db.query(`DELETE FROM brands WHERE name LIKE 'E2E %'`);
  await db.query(`DELETE FROM collections WHERE name LIKE 'E2E %'`);
  await db.query(`DELETE FROM newsletter_subscribers WHERE email LIKE 'e2e%@example.com'`);
  await db.query(`DELETE FROM search_log WHERE term LIKE 'zzqxv%'`);
  await cleanup();
});

test.describe('brands and collections', () => {
  test('shoppers browse a brand and a collection, and the product page links back', async ({ page }) => {
    const a = await seedProduct({ price: 30 }); const b = await seedProduct({ price: 60, stock: 0 });
    const brand = await adminApi(admin, '/brands', { name: 'E2E Acme' });
    expect(brand.status).toBe(201);
    const col = await adminApi(admin, '/collections', { name: 'E2E Picks' });
    for (const p of [a, b]) await adminApi(admin, `/products/${p.productid}/details`, { brandID: brand.data.brand.brandid }, 'PATCH');
    await adminApi(admin, `/collections/${col.data.collection.collectionid}/products`, { productIDs: [a.productid] }, 'PUT');
    await adminApi(admin, `/products/${a.productid}/details`, { returnWindowDays: 14 }, 'PATCH');

    await page.goto('/brands');
    await expect(page.getByRole('link', { name: /E2E Acme/ })).toBeVisible();
    await page.getByRole('link', { name: /E2E Acme/ }).click();
    await expect(page).toHaveURL(/\/brands\/e2e-acme$/);
    await expect(page.getByRole('heading', { name: 'E2E Acme' })).toBeVisible();
    await expect(page.getByText(a.title)).toBeVisible();
    await expect(page.getByText(b.title)).toBeVisible();

    // Filters live in the address: opening a shared link applies them, and ticking the box writes them.
    await page.goto('/brands/e2e-acme?instock=1');
    await expect(page.getByText(a.title)).toBeVisible();
    await expect(page.getByText(b.title)).toHaveCount(0);
    await page.getByLabel('In stock only').uncheck();
    await expect(page.getByText(b.title)).toBeVisible();
    await expect(page).not.toHaveURL(/instock/);
    await page.getByLabel('Sort by').selectOption('price-desc');
    await expect(page).toHaveURL(/sort=price-desc/);

    await page.goto('/collections/e2e-picks');
    await expect(page.getByText(a.title)).toBeVisible();
    await expect(page.getByText(b.title)).toHaveCount(0);

    await page.goto(`/product/${a.productid}`);
    await expect(page.getByRole('link', { name: 'E2E Acme' })).toHaveAttribute('href', '/brands/e2e-acme');
    await expect(page.getByText('Returns within 14 days of delivery')).toBeVisible();
    await page.goto('/brands/no-such-brand');
    await expect(page.getByText('Brand not found')).toBeVisible();
  });
});

test.describe('header search', () => {
  test('suggests products while typing and opens the one chosen', async ({ page }) => {
    const p = await seedProduct();
    await page.goto('/');
    const box = page.getByRole('combobox', { name: 'Search products' });
    await box.fill(p.title);
    const option = page.getByRole('option').filter({ hasText: p.title });
    await expect(option).toBeVisible();
    await box.press('ArrowDown');
    await box.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/product/${p.productid}$`));
  });

  test('records a search with no results for the admin report', async ({ page, context }) => {
    await page.goto('/search/zzqxv-nomatchzz');
    await expect(page.getByText(/no products|not found|nothing/i).first()).toBeVisible();
    await expect.poll(async () => (await db.query(`SELECT COUNT(*)::int AS n FROM search_log WHERE term = 'zzqxv nomatchzz' AND results = 0`)).rows[0].n).toBeGreaterThan(0);
    await loginAs(context, admin);
    await page.goto('/admin/search');
    await expect(page.getByRole('heading', { name: 'Search insights' })).toBeVisible();
    await expect(page.getByText('zzqxv nomatchzz').first()).toBeVisible();
  });
});

test.describe('newsletter and dark mode', () => {
  test('a visitor subscribes from the footer', async ({ page }) => {
    const email = `e2e${Date.now()}@example.com`;
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Newsletter' });
    await form.getByLabel('Email address').fill(email);
    await form.getByRole('button', { name: 'Subscribe' }).click();
    // New subscribers confirm by email (double opt-in), so the message points at their inbox.
    await expect(form.getByText(/check your inbox|thanks for subscribing/i)).toBeVisible();
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM newsletter_subscribers WHERE email = $1`, [email])).rows[0].n).toBe(1);
  });

  test('dark mode switches on, is remembered, and can be switched off', async ({ page }) => {
    await page.goto('/about');
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(html).toHaveClass(/dark/);
    await page.reload();
    await expect(html).toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(html).not.toHaveClass(/dark/);
  });
});

test.describe('admin order totals', () => {
  test('a cash-on-delivery order lists its fee, so the lines add up to the total', async ({ page, context }) => {
    const user = await seedUser('customer'); const p = await seedProduct({ price: 40 });
    const orderid = await placeCodOrder(user, p);
    await loginAs(context, admin);
    await page.goto(`/admin/orders/${orderid}`);
    await expect(page.getByText('Cash on delivery fee')).toBeVisible();
    await expect(page.getByText('$60.00')).toBeVisible();
  });
});
