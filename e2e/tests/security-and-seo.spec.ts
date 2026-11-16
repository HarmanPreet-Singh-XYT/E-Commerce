import { expect, test, type Page } from '@playwright/test';
import { api, cleanup, db, deliver, loginAs, placeCodOrder, seedProduct, seedUser, BASE_URL, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

let admin: TestUser;
let customer: TestUser;

test.beforeAll(async () => {
  admin = await seedUser('admin', false);
  customer = await seedUser('customer');
});
test.afterAll(async () => {
  await db.query(`DELETE FROM shipping_rates`);
  await db.query(`DELETE FROM products WHERE title LIKE 'E2E New %'`);
  await cleanup();
});

test.describe('browser protections', () => {
  test('the script policy uses a fresh nonce per request, and pages run without policy violations', async ({ page, request }) => {
    const a = (await request.get('/')).headers()['content-security-policy'];
    const b = (await request.get('/')).headers()['content-security-policy'];
    expect(a).toMatch(/script-src[^;]*'nonce-[^']+'[^;]*'strict-dynamic'/);
    expect(a).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(a).not.toBe(b);
    const violations: string[] = [];
    page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text()); });
    for (const path of ['/', '/sign-in']) { await page.goto(path); await page.waitForLoadState('networkidle'); }
    expect(violations).toEqual([]);
  });

  test('every page carries the security headers and no framework banner', async ({ request }) => {
    for (const path of ['/', '/sign-in', '/admin']) {
      const res = await request.get(path, { maxRedirects: 0 });
      const h = res.headers();
      expect(h['x-frame-options'], path).toBe('DENY');
      expect(h['x-content-type-options'], path).toBe('nosniff');
      expect(h['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
      expect(h['content-security-policy'], path).toContain("frame-ancestors 'none'");
      expect(h['content-security-policy'], path).toContain("object-src 'none'");
      expect(h['x-powered-by'], path).toBeUndefined();
    }
  });

  test('the CSP blocks nothing the real pages need', async ({ page, context }) => {
    const product = await seedProduct();
    await loginAs(context, customer);
    const violations: string[] = [];
    page.on('console', m => { if (/content security policy/i.test(m.text())) violations.push(`${page.url()} :: ${m.text().slice(0, 160)}`); });
    for (const path of ['/', '/sign-in', `/product/${product.productid}`, `/checkout/${product.productid}/${product.sizeid}/${product.colorid}`, '/orders', '/account-settings']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    }
    expect(violations).toEqual([]);
  });

  test('admin pages are never cached or indexed', async ({ request }) => {
    const res = await request.get('/admin', { maxRedirects: 0 });
    expect(res.headers()['cache-control']).toContain('no-store');
    expect(res.headers()['x-robots-tag']).toContain('noindex');
  });
});

test.describe('session cookie', () => {
  const signIn = async (page: Page, email: string, remember: boolean) => {
    await page.goto('/sign-in');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('Passw0rd!Pass');
    if (remember) await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /sign in|log in/i }).first().click();
  };
  const sessionCookie = async (context: import('@playwright/test').BrowserContext) => {
    await expect.poll(async () => (await context.cookies()).some(c => c.name === 'sessionhold')).toBe(true);
    return (await context.cookies()).find(c => c.name === 'sessionhold')!;
  };

  test('without "remember me" the cookie is a browser-session cookie, httpOnly and SameSite=Lax', async ({ page, context }) => {
    const user = await seedUser('customer');
    await signIn(page, user.email, false);
    const cookie = await sessionCookie(context);
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
    expect(cookie.expires).toBe(-1); // dies with the browser; it used to outlive the token by ~2.7 years
    expect(await page.evaluate(() => document.cookie)).not.toContain('sessionhold');
  });

  test('"remember me" keeps the cookie for a week, not for years', async ({ page, context }) => {
    const user = await seedUser('customer');
    await signIn(page, user.email, true);
    const cookie = await sessionCookie(context);
    const days = (cookie.expires - Date.now() / 1000) / 86400;
    expect(days).toBeGreaterThan(6.5);
    expect(days).toBeLessThanOrEqual(7.1); // was ~19 years before the maxAge unit fix
  });

  test('wrong credentials show the same failure whether or not the email exists', async ({ page }) => {
    const known = await seedUser('customer');
    const outcomes: string[] = [];
    for (const email of [known.email, `nobody${Date.now()}@example.com`]) {
      await page.goto('/sign-in');
      await page.locator('#email').fill(email);
      await page.locator('#password').fill('wrong-password-1');
      await page.getByRole('button', { name: /sign in|log in/i }).first().click();
      await expect(page).toHaveURL(/\/sign-in/);
      await page.waitForTimeout(800);
      outcomes.push((await page.locator('body').innerText()).replace(/\s+/g, ' '));
    }
    expect(outcomes[0]).toBe(outcomes[1]);
  });
});

test.describe('tampering with server actions', () => {
  // The browser calls Next "server actions" with arguments it controls. A malicious user can rewrite
  // those in transit, so the identity inside them must never be trusted.
  test('swapping in a victim\'s userid when placing an order changes nothing for the victim', async ({ page, context }) => {
    const attacker = await seedUser('customer');
    const victim = await seedUser('customer');
    const product = await seedProduct({ stock: 5 });
    await loginAs(context, attacker);

    let tampered = 0;
    await page.route('**/checkout/**', async route => {
      const req = route.request();
      const body = req.postData();
      if (req.method() === 'POST' && req.headers()['next-action'] && body?.includes(`"userid":${attacker.userid}`)) {
        tampered++;
        return route.continue({ postData: body.replace(`"userid":${attacker.userid}`, `"userid":${victim.userid}`) });
      }
      return route.continue();
    });

    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(alert(page)).toBeVisible();          // refused, and the customer is told
    expect(tampered).toBeGreaterThan(0);              // the attack really was sent
    await expect(page).toHaveURL(/\/checkout\//);
    const orders = (await db.query(`SELECT COUNT(*)::int AS n FROM orders WHERE userid IN ($1,$2)`, [attacker.userid, victim.userid])).rows[0].n;
    expect(orders).toBe(0);
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [product.productid])).rows[0].stock).toBe(5);
  });

  test('without a session the same action is refused outright', async ({ page, context }) => {
    const user = await seedUser('customer');
    const product = await seedProduct({ stock: 5 });
    await loginAs(context, user);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await context.clearCookies(); // session disappears (expired / signed out in another tab)
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(alert(page)).toBeVisible();
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM orders WHERE userid = $1`, [user.userid])).rows[0].n).toBe(0);
  });
});

test.describe('account security', () => {
  test('changing your password needs the current one, and keeps you signed in afterwards', async ({ page, context }) => {
    const user = await seedUser('customer');
    await loginAs(context, user);
    await page.goto('/account-settings');
    await page.getByRole('button', { name: 'Change Password' }).click();

    await page.locator('#updateValue').fill('BrandNewPass1!x');
    await page.locator('#currentPassword').fill('not-my-password');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(alert(page)).toContainText('current password was incorrect');
    await page.getByRole('button', { name: 'OK' }).click();

    await page.getByRole('button', { name: 'Change Password' }).click();
    await page.locator('#updateValue').fill('BrandNewPass1!x');
    await page.locator('#currentPassword').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByText('Your password was changed.')).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();

    // The old token is dead, but this browser was handed a fresh one.
    expect((await api('/api/user/addresses', {}, { token: user.token })).status).toBe(401);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Basic info' })).toBeVisible();
    // New password signs in; old one does not.
    expect((await api('/api/user/signin/false', { email: user.email, password: 'BrandNewPass1!x' })).status).toBe(200);
    expect((await api('/api/user/signin/false', { email: user.email, password: 'Passw0rd!Pass' })).status).toBe(401);
  });
});

test.describe('checkout feedback', () => {
  test('tells the customer when an item sold out instead of failing silently', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ stock: 1 });
    await loginAs(context, buyer);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    // Someone else buys the last one while this customer is looking at the page.
    await placeCodOrder(await seedUser('customer'), product);
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(alert(page)).toContainText(/insufficient stock/i);
    await expect(page).toHaveURL(/\/checkout\//);
  });
});

test.describe('invoices', () => {
  test('owner and admin can download a PDF; strangers and anonymous visitors cannot', async ({ page, context, browser }) => {
    const product = await seedProduct({ price: 60 });
    const orderid = await placeCodOrder(customer, product);
    await deliver(admin, orderid);

    await loginAs(context, customer);
    await page.goto(`/order-detail/${orderid}`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download invoice' }).click()]);
    expect(download.suggestedFilename()).toBe(`INV-${String(orderid).padStart(8, '0')}.pdf`);
    const fs = await import('fs');
    expect(fs.readFileSync(await download.path() as string).subarray(0, 5).toString()).toBe('%PDF-');

    const res = await context.request.get(`/invoice/${orderid}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');

    const stranger = await browser.newContext({ baseURL: BASE_URL });
    await loginAs(stranger, await seedUser('customer'));
    expect((await stranger.request.get(`/invoice/${orderid}`)).status()).toBe(404);
    const anon = await browser.newContext({ baseURL: BASE_URL });
    const anonRes = await anon.request.get(`/invoice/${orderid}`, { maxRedirects: 0 });
    expect([302, 307]).toContain(anonRes.status());
    expect(anonRes.headers()['location']).toContain('/sign-in');
    const adminCtx = await browser.newContext({ baseURL: BASE_URL });
    await loginAs(adminCtx, admin);
    expect((await adminCtx.request.get(`/invoice/${orderid}`)).status()).toBe(200);
    await Promise.all([stranger.close(), anon.close(), adminCtx.close()]);
  });
});

test.describe('admin: add a product', () => {
  test('create it in the form, then see it live with correct metadata', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/products/new');
    const title = `E2E New Gadget ${Date.now().toString(36)}`;
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Description', { exact: true }).fill('A very handy gadget for end-to-end tests.');
    await page.getByLabel('Category').selectOption({ index: 1 });
    await page.getByLabel('List price ($)').fill('1200');
    await page.getByLabel('Selling price ($)').fill('1099.5'); // over the old $999.99 column limit
    await page.getByLabel('Units in stock').fill('7');
    await page.getByLabel('Image 1 link').fill('https://example.com/gadget.png');
    await page.getByLabel('Image 1 description').fill('The gadget');
    await page.getByRole('button', { name: 'Add colour' }).click();
    await page.getByRole('button', { name: 'Add size' }).click();
    await page.getByLabel('Size 1 name').fill('M');
    await expect(page.getByText('8% off the list price')).toBeVisible();
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByRole('status')).toContainText('created');

    const row = (await db.query(`SELECT productid, stock, discount FROM products WHERE title = $1`, [title])).rows[0];
    expect(row.stock).toBe(7);
    expect(Number(row.discount)).toBe(1099.5);

    await page.goto(`/product/${row.productid}`);
    await expect(page).toHaveTitle(`${title} | H-Commerce`);
    await expect(page.getByText(title).first()).toBeVisible();
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
    expect(ld).toMatchObject({ '@type': 'Product', name: title, offers: { price: '1099.50', priceCurrency: 'USD', availability: 'https://schema.org/InStock' } });
    expect(await page.locator('meta[property="og:title"]').getAttribute('content')).toBe(title);
    expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toContain(`/product/${row.productid}`);
  });

  test('refuses a javascript: image link and shows why, creating nothing', async ({ page, context }) => {
    await loginAs(context, admin);
    const before = (await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n;
    await page.goto('/admin/products/new');
    await page.getByLabel('Title').fill('E2E New Sneaky');
    await page.getByLabel('Description', { exact: true }).fill('d');
    await page.getByLabel('Category').selectOption({ index: 1 });
    await page.getByLabel('List price ($)').fill('10');
    await page.getByLabel('Selling price ($)').fill('10');
    await page.getByLabel('Units in stock').fill('1');
    await page.getByLabel('Image 1 link').fill('javascript:alert(1)'); // <input type=url> accepts this; the server must not
    await page.getByLabel('Image 1 description').fill('alt');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(alert(page)).toBeVisible();
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products`)).rows[0].n).toBe(before);
  });
});

test.describe('admin: shipping rates', () => {
  test('a country rate set in the admin changes what that customer is charged at checkout', async ({ page, context }) => {
    const buyer = await seedUser('customer'); // seeded address is in India
    const product = await seedProduct({ price: 30 });
    await loginAs(context, admin);
    await page.goto('/admin/shipping');
    await page.getByLabel('Country (or *)').fill('India');
    await page.getByLabel('Shipping cost ($)').fill('3.5');
    await page.getByLabel('Free over ($)').fill('500');
    await page.getByRole('button', { name: 'Save rate' }).click();
    await expect(page.getByRole('status')).toContainText('Rate saved for India');
    await expect(page.getByRole('row').filter({ hasText: 'India' })).toContainText('$3.50');

    await context.clearCookies();
    await loginAs(context, buyer);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await expect(page.locator('dl', { hasText: 'Shipping Charge' })).toContainText('$3.50');
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('$48.50'); // 30 + 3.5 + 15
  });
});

test.describe('search engines', () => {
  test('robots.txt hides private areas and points at the sitemap', async ({ request }) => {
    const body = await (await request.get('/robots.txt')).text();
    expect(body).toContain('Disallow: /admin');
    expect(body).toContain('Disallow: /order-detail/');
    expect(body).toMatch(/Sitemap: .*\/sitemap\.xml/);
  });

  test('sitemap.xml lists products and categories as valid XML', async ({ request }) => {
    const product = await seedProduct();
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('xml');
    const xml = await res.text();
    expect(xml).toContain('<urlset');
    expect(xml).toContain(`/product/${product.productid}</loc>`);
    expect(xml).toMatch(/\/categories\/[a-z]+<\/loc>/);
    expect(xml).not.toContain('/admin');
  });
});
