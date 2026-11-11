import { expect, test } from '@playwright/test';
import { adminApi, api, cleanup, db, formToken, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

/** Every admin screen at phone width, light and dark: nothing may crash or scroll the page sideways (wide tables scroll inside their own box). */
const SHOTS = process.env.PHONE_SHOTS;
let admin: TestUser, buyer: TestUser, product: any, orderid: number, sellerId: number, conversationid: number | undefined;

test.beforeAll(async () => {
  admin = await seedUser('admin', false); buyer = await seedUser('customer');
  product = await seedProduct({ price: 40, stock: 20 });
  orderid = await placeCodOrder(buyer, product);
  const owner = await seedUser('customer');
  const a = await api('/api/seller/apply', { accept_terms: true, company_name: 'E2E Phone Admin Shop', ...(await formToken()) }, { token: owner.token });
  sellerId = a.data.seller_id;
  await adminApi(admin, `/sellers/${sellerId}/status`, { status: 'approved' });
  await db.query(`INSERT INTO coupons (code, discount_type, discount_value, active) VALUES ('E2EPHONE','percent',10,true)`).catch(() => {});
  await db.query(`INSERT INTO return_requests (orderid, userid, reason, status) VALUES ($1,$2,'E2E phone return','Requested')`, [orderid, buyer.userid]).catch(() => {});
});
test.afterAll(async () => { await db.query(`DELETE FROM return_requests WHERE reason = 'E2E phone return'`).catch(() => {}); await cleanup(); });

const paths = () => ['/admin', '/admin/activity', '/admin/articles', '/admin/banners', '/admin/brands', '/admin/categories', '/admin/collections', '/admin/conversations',
  '/admin/coupons', '/admin/currencies', '/admin/customers', `/admin/customers/${buyer.userid}`, '/admin/deals', '/admin/gift-cards', '/admin/messages', '/admin/newsletter',
  '/admin/orders', `/admin/orders/${orderid}`, '/admin/products', `/admin/products/${product.productid}`, '/admin/products/import', '/admin/products/new', '/admin/returns',
  '/admin/reviews', '/admin/search', '/admin/sellers', `/admin/sellers/${sellerId}`, '/admin/settings', '/admin/shipping'];

for (const theme of ['light', 'dark']) {
  test(`admin on a phone, ${theme}`, async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const bad: string[] = [];
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, baseURL,
      storageState: { cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: 'cookieConsent.v1', value: 'declined' }, { name: 'theme', value: theme }] }] } });
    await loginAs(ctx, admin);
    for (const path of paths()) {
      const page = await ctx.newPage();
      const errs: string[] = []; page.on('pageerror', e => errs.push(e.message.slice(0, 100)));
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      const o = await page.evaluate(() => {
        const w = document.documentElement.clientWidth, bad: string[] = [];
        document.querySelectorAll('body *').forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.right > w + 1 || r.left < -1)) {
            let p: Element | null = el.parentElement, clipped = false;
            while (p && p !== document.body) { if (getComputedStyle(p).overflowX !== 'visible') { clipped = true; break; } p = p.parentElement; }
            if (!clipped) bad.push(el.tagName.toLowerCase() + '.' + String((el as HTMLElement).className).split(' ').slice(0, 3).join('.') + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
          }
        });
        return { scroll: document.documentElement.scrollWidth > w + 1, bad: bad.slice(0, 4) };
      });
      if (o.scroll || o.bad.length) bad.push(`${path}: ${o.scroll ? 'SIDEWAYS ' : ''}${o.bad.join(' | ')}`);
      if (await page.getByText('This page couldn’t load').count()) bad.push(`${path}: crashed`);
      if (errs.length) bad.push(`${path}: ${errs.join('; ')}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-${theme}-${path.replace(/\W+/g, '_')}.png`, fullPage: true });
      await page.close();
    }
    await ctx.close();
    expect(bad, bad.join('\n')).toEqual([]);
  });
}
