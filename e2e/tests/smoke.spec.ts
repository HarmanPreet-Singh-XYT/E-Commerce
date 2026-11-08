import { expect, test } from '@playwright/test';
import { db } from './support';

/**
 * Loads the pages every visitor touches and fails on ANY uncaught browser error or
 * the Next.js "This page couldn't load" fallback. Targeted tests only exercise the
 * flows they know about; this catches a crash on a page nobody thought to open
 * (e.g. products without colours breaking the home page and every listing).
 */
test.describe('pages render without runtime errors', () => {
  test.use({ actionTimeout: 5000 });

  const paths = async () => {
    const prod = (await db.query(`SELECT productid FROM products WHERE archived_at IS NULL AND productid IN (SELECT productid FROM productimages) ORDER BY productid LIMIT 1`)).rows[0].productid;
    // A product with no colours/sizes/category is the shape that has broken pages before.
    const bare = (await db.query(`INSERT INTO products (title, description, price, discount, stock) VALUES ('E2E Widget smoke bare','d',9,9,3) RETURNING productid`)).rows[0].productid;
    await db.query(`INSERT INTO productparams (productid, issale, isnew, isdiscount, sold) VALUES ($1,false,true,false,0)`, [bare]);
    await db.query(`INSERT INTO productimages (productid, imglink, imgalt, isprimary) VALUES ($1,'/favicon.ico','x',true)`, [bare]);
    const cat = (await db.query(`SELECT maincategory, name FROM categories WHERE maincategory IS NOT NULL LIMIT 1`)).rows[0];
    return ['/', '/about', '/blog', '/contact', '/our-services', '/policy', '/policy/privacypolicy', '/policy/terms&conditions', '/policy/refund&cancellation',
      '/sign-in', '/sign-up', '/forgot-password', '/signed-out', '/securepayment', '/orders', '/cart-checkout', '/account-settings', '/guest-cart-checkout',
      `/product/${prod}`, `/product/${bare}`, `/all-reviews/${prod}`, `/categories/${cat.maincategory.toLowerCase()}`,
      `/sub-category/${cat.maincategory.toLowerCase()}/${cat.name.split(' ').join('-')}`, '/search/shirt', '/search/zzzznomatch', '/product/999999999'];
  };

  for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`${name}: no page crashes`, async ({ browser }) => {
      test.setTimeout(180_000);
      const ctx = await browser.newContext({ viewport, baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
      const failures: string[] = [];
      for (const path of await paths()) {
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('pageerror', e => errors.push(e.message.slice(0, 120)));
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(400);
        if (await page.getByText("This page couldn’t load").count()) errors.push('Next.js error fallback shown');
        if (errors.length) failures.push(`${path}: ${[...new Set(errors)].join('; ')}`);
        await page.close();
      }
      await ctx.close();
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }

  test.afterAll(async () => { await db.query(`DELETE FROM products WHERE title = 'E2E Widget smoke bare'`); });
});
