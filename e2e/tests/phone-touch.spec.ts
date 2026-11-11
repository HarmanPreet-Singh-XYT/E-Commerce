import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, formToken, loginAs, seedProduct, seedUser, type TestUser } from './support';

/**
 * Phone-sized checks that need fingers rather than just a look: seller screens, the slide-in menus and
 * panels, the currency picker and search. Taps use the touch screen, and every panel must sit inside the screen.
 */
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
/** A slide-in panel ends up inside the screen once its animation has finished. */
const inside = async (page: Page, sel: string) => {
  await expect.poll(async () => {
    const b = await page.locator(sel).first().boundingBox();
    return !!b && b.x >= -1 && b.x + b.width <= 376;
  }, { message: `${sel} slides fully on screen` }).toBe(true);
};

let admin: TestUser, buyer: TestUser, seller: TestUser, product: any;
test.beforeAll(async () => {
  await db.query(`UPDATE currencies SET rate = 0.5, enabled = true WHERE code = 'EUR'`);
  admin = await seedUser('admin', false); buyer = await seedUser('customer');
  seller = await seedUser('customer');
  const a = await api('/api/seller/apply', { accept_terms: true, company_name: 'E2E Phone Shop', ...(await formToken()) }, { token: seller.token });
  await adminApi(admin, `/sellers/${a.data.seller_id}/status`, { status: 'approved' });
  product = await seedProduct({ price: 40, stock: 20 });
  await db.query(`UPDATE products SET seller_id = $2 WHERE productid = $1`, [product.productid, a.data.seller_id]);
  await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,1,$3,$4)`, [buyer.userid, product.productid, product.sizeid, product.colorid]);
});
test.afterAll(async () => {
  await db.query(`UPDATE currencies SET enabled = false, rate = 0.92 WHERE code = 'EUR'`);
  await cleanup();
});

test.describe('seller screens on a phone', () => {
  for (const theme of ['light', 'dark']) {
    test(`${theme}: no seller page scrolls sideways`, async ({ browser, baseURL }) => {
      test.setTimeout(180_000);
      const bad: string[] = [];
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, baseURL,
        storageState: { cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: 'cookieConsent.v1', value: 'declined' }, { name: 'theme', value: theme }] }] } });
      await loginAs(ctx, seller);
      for (const path of ['/seller', '/seller/products', '/seller/products/new', `/seller/products/${product.productid}`, '/seller/products/import', '/seller/orders',
        '/seller/earnings', '/seller/coupons', '/seller/reports', '/seller/messages', '/seller/profile', '/seller/returns', '/seller/reviews']) {
        const page = await ctx.newPage();
        const errs: string[] = []; page.on('pageerror', e => errs.push(e.message.slice(0, 100)));
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(400);
        if (await sideways(page)) bad.push(`${path} scrolls sideways`);
        if (await page.getByText('This page couldn’t load').count()) bad.push(`${path} crashed`);
        if (errs.length) bad.push(`${path}: ${errs.join('; ')}`);
        await page.close();
      }
      await ctx.close();
      expect(bad, bad.join('\n')).toEqual([]);
    });
  }
});

test.describe('menus and panels with a finger', () => {
  const tap = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).locator('visible=true').first().tap();

  test('the menu opens inside the screen, switches currency and closes by tapping outside', async ({ page }) => {
    await page.goto(`/product/${product.productid}`);
    await expect(page.getByText('$40.00').first()).toBeVisible();
    await tap(page, 'Open menu');
    await inside(page, 'div.fixed.w-\\[320px\\]');
    await page.locator('select[aria-label=Currency]:visible').selectOption('EUR');
    await page.touchscreen.tap(360, 400); // the dimmed area beside the menu
    await expect(page.locator('div.fixed.w-\\[320px\\].translate-x-0')).toHaveCount(0);
    await expect(page.getByText('€20.00').first()).toBeVisible();
    expect(await sideways(page)).toBe(false);
  });

  test('categories open from the bottom bar and a tap leads somewhere', async ({ page }) => {
    await page.goto('/about');
    await tap(page, 'Browse categories');
    await inside(page, 'div.fixed.w-\\[320px\\]');
    await page.getByRole('link', { name: 'Cosmetics', exact: true }).locator('visible=true').first().tap();
    await expect(page).toHaveURL(/categories|sub-category/);
    expect(await sideways(page)).toBe(false);
  });

  test('the cart panel holds the item, fits the screen and reaches checkout', async ({ page, context }) => {
    await loginAs(context, buyer);
    await page.goto('/about');
    await tap(page, 'Open cart');
    const panel = page.locator('div.pointer-events-auto.max-w-md').filter({ hasText: product.title });
    await expect(panel).toBeVisible();
    await expect.poll(async () => { const b = await panel.boundingBox(); return !!b && b.x >= 0 && b.x + b.width <= 376; }, { message: 'cart panel fits the screen' }).toBe(true);
    await expect(panel.getByRole('button', { name: /close/i })).toBeInViewport();
    const go = panel.getByRole('link', { name: /check ?out/i }).or(panel.getByRole('button', { name: /check ?out/i })).first();
    await expect(go).toBeVisible();
    const g = (await go.boundingBox())!;
    expect(g.height).toBeGreaterThanOrEqual(36);
    await go.tap();
    await expect(page).toHaveURL(/cart-checkout/);
    expect(await sideways(page)).toBe(false);
  });

  test('the favourites panel opens inside the screen', async ({ page, context }) => {
    await loginAs(context, buyer);
    await page.goto('/about');
    await tap(page, 'Open favourites');
    const dlg = page.locator('div.pointer-events-auto.max-w-md');
    await expect(dlg).toBeVisible();
    await expect.poll(async () => { const b = await dlg.boundingBox(); return !!b && b.x >= 0 && b.x + b.width <= 376; }).toBe(true);
    await expect(dlg.getByRole('button', { name: /close/i })).toBeInViewport();
  });

  test('typing in the header search offers suggestions that can be tapped', async ({ page }) => {
    await page.goto('/');
    const box = page.getByPlaceholder(/product name/i).locator('visible=true').first();
    await box.tap();
    await box.fill(product.title.slice(0, 12));
    const hit = page.getByRole('option').or(page.getByRole('link', { name: product.title })).first();
    await expect(hit).toBeVisible();
    const b = (await hit.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(376);
    await hit.tap();
    await expect(page).toHaveURL(new RegExp(`/product/${product.productid}`));
  });

  test('bottom bar buttons are large enough to hit', async ({ page }) => {
    await page.goto('/about');
    for (const name of ['Open menu', 'Browse categories', 'Home', 'Open favourites', 'Open cart']) {
      const b = (await page.getByRole('button', { name, exact: true }).locator('visible=true').first().boundingBox())!;
      expect(b.width, name).toBeGreaterThanOrEqual(30);
      expect(b.height, name).toBeGreaterThanOrEqual(30);
    }
  });
});
