import { expect, test } from '@playwright/test';
import { adminApi, api, cleanup, db, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

const SHOTS = process.env.PHONE_SHOTS;
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

/** Every element wider than the screen, so a sideways-scrolling page names its culprit. */
const overflow = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const bad: string[] = [];
  document.querySelectorAll('body *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > w + 1 || r.left < -1)) {
      let p: Element | null = el.parentElement, clipped = false;
      while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') { clipped = true; break; } p = p.parentElement; }
      if (!clipped) bad.push(el.tagName.toLowerCase() + '.' + String((el as HTMLElement).className).split(' ').slice(0, 3).join('.') + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
  });
  return { scroll: document.documentElement.scrollWidth > w + 1, bad: bad.slice(0, 6) };
});

let admin: TestUser, buyer: TestUser, product: any, orderid: number;
const failures: string[] = [];
test.beforeAll(async () => {
  await db.query(`UPDATE currencies SET rate = 0.5, enabled = true WHERE code = 'EUR'`);
  admin = await seedUser('admin'); buyer = await seedUser('customer');
  product = await seedProduct({ price: 40 });
  const b = await adminApi(admin, '/brands', { name: 'E2E Phone Brand' });
  await adminApi(admin, `/products/${product.productid}/details`, { brandID: b.data.brand.brandid }, 'PATCH');
  orderid = await placeCodOrder(buyer, product);
});
test.afterAll(async () => {
  await db.query(`UPDATE currencies SET enabled = false, rate = 0.92 WHERE code = 'EUR'`);
  await db.query(`DELETE FROM brands WHERE name LIKE 'E2E %'`);
  await cleanup();
  expect(failures, failures.join('\n')).toEqual([]);
});

const pages: [string, string, 'guest' | 'buyer' | 'admin'][] = [
  ['home', '/', 'guest'], ['brands', '/brands', 'guest'], ['product', '/product/PID', 'guest'], ['search', '/search/e2e', 'guest'],
  ['cart', '/cart-checkout', 'buyer'], ['checkout', '/checkout/PID/SID/CID', 'buyer'], ['orders', '/orders', 'buyer'], ['order', '/order-detail/OID', 'buyer'],
  ['account', '/account-settings', 'buyer'], ['messages', '/messages', 'buyer'], ['wishlist', '/account-settings', 'buyer'],
  ['signin', '/sign-in', 'guest'], ['signup', '/sign-up', 'guest'],
  ['a-dash', '/admin', 'admin'], ['a-orders', '/admin/orders', 'admin'], ['a-order', '/admin/orders/OID', 'admin'], ['a-products', '/admin/products', 'admin'],
  ['a-brands', '/admin/brands', 'admin'], ['a-currencies', '/admin/currencies', 'admin'], ['a-newsletter', '/admin/newsletter', 'admin'], ['a-search', '/admin/search', 'admin'],
];
for (const theme of ['light', 'dark']) for (const currency of theme === 'light' ? ['USD', 'EUR'] : ['EUR']) {
  test(`phone ${theme} ${currency}`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    for (const [name, tpl, who] of pages) {
      const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, baseURL,
        storageState: { cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: 'cookieConsent.v1', value: 'declined' }, { name: 'currency.v1', value: currency }, { name: 'theme', value: theme }] }] } });
      if (who !== 'guest') await loginAs(ctx, who === 'admin' ? admin : buyer);
      const page = await ctx.newPage();
      const errs: string[] = []; page.on('pageerror', e => errs.push(e.message.slice(0, 100)));
      const path = tpl.replace('PID', String(product.productid)).replace('SID', String(product.sizeid)).replace('CID', String(product.colorid)).replace('OID', String(orderid));
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);
      const o = await overflow(page);
      if (o.scroll || o.bad.length) failures.push(`[${theme}/${currency}] ${name} ${path}: ${o.scroll ? 'SCROLLS SIDEWAYS ' : ''}${o.bad.join(' | ')}`);
      if (errs.length) failures.push(`[${theme}/${currency}] ${name}: ${errs.join('; ')}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${theme}-${currency}-${name}.png`, fullPage: true });
      await ctx.close();
    }
  });
}
