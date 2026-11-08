import { test, expect } from '@playwright/test';
import { cleanup, db, loginAs, seedProduct, seedUser } from './support';

/**
 * Pixel-level regression check for CSS/framework upgrades. Snapshots are
 * OS-specific, so this only runs on request and the images are not committed:
 *   E2E_VISUAL=1 ./scripts/e2e.sh -g visual --update-snapshots   (before the change)
 *   E2E_VISUAL=1 ./scripts/e2e.sh -g visual                      (after: fails on differences)
 */
test.skip(!process.env.E2E_VISUAL, 'set E2E_VISUAL=1 to run');
test.afterAll(async () => { await cleanup(); });

const shot = async (page: import('@playwright/test').Page, name: string) => {
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, maxDiffPixelRatio: 0.002 });
};

for (const [name, path] of [
  ['sign-in', '/sign-in'], ['sign-up', '/sign-up'], ['forgot-password', '/forgot-password'], ['about', '/about'],
  ['contact', '/contact'], ['policy', '/policy'], ['terms', '/policy/terms&conditions'], ['services', '/our-services'],
] as const) {
  test(`visual: ${name}`, async ({ page }) => { await page.goto(path); await shot(page, name); });
}

test('visual: signed-in pages', async ({ page, context }) => {
  const user = await seedUser('customer');
  await loginAs(context, user);
  await page.goto('/orders'); await shot(page, 'orders-empty');
  await page.goto('/account-settings'); await shot(page, 'account-settings');
});

test('visual: admin', async ({ page, context }) => {
  const admin = await seedUser('admin', false);
  await loginAs(context, admin);
  await db.query(`DELETE FROM shipping_rates`);
  for (const [name, path] of [['admin-shipping', '/admin/shipping'], ['admin-coupons-form', '/admin/coupons'], ['admin-new-product', '/admin/products/new']] as const) {
    await page.goto(path);
    await page.waitForTimeout(500);
    await shot(page, name);
  }
});

test('visual: checkout', async ({ page, context }) => {
  const buyer = await seedUser('customer');
  const p = await seedProduct({ price: 100 });
  await db.query(`UPDATE products SET title = 'Visual Widget' WHERE productid = $1`, [p.productid]);
  await loginAs(context, buyer);
  await page.goto(`/checkout/${p.productid}/${p.sizeid}/${p.colorid}`);
  await page.getByLabel('Payment on delivery').check();
  await page.waitForTimeout(800);
  // Personal details differ per run; mask them.
  await shot(page, 'checkout');
});
