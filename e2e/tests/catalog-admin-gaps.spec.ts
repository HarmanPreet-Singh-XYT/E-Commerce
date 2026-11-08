import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');
let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => {
  await db.query(`DELETE FROM articles WHERE title LIKE 'E2E Article%'`);
  await db.query(`UPDATE products SET categoryid = NULL WHERE categoryid IN (SELECT categoryid FROM categories WHERE name LIKE 'E2E Many%')`);
  await db.query(`DELETE FROM categories WHERE name LIKE 'E2E Many%'`);
  await cleanup();
});

test.describe('browsing: sort and pagination', () => {
  test('a big category is split into pages and can be sorted', async ({ page }) => {
    const cat = (await db.query(`INSERT INTO categories (name, maincategory, slug) VALUES ('E2E Many Things','ELECTRONICS',$1) RETURNING categoryid`, [`electronics-e2e-many-${Date.now()}`])).rows[0].categoryid;
    const prices = [31, 7, 19, 55, 3, 44, 12, 28, 60, 9, 25, 38, 5, 70]; // 14 products: 12 on page one, 2 on page two
    const ids: number[] = [];
    for (const price of prices) {
      const p = await seedProduct({ price });
      await db.query(`UPDATE products SET categoryid = $2, title = $3 WHERE productid = $1`, [p.productid, cat, `E2E Many ${String(price).padStart(3, '0')}`]);
      ids.push(p.productid);
    }
    await page.goto('/sub-category/electronics/E2E-Many-Things');
    const titles = async () => (await page.locator('a[href^="/product/"]').evaluateAll(els => [...new Set(els.map(e => (e as HTMLAnchorElement).textContent?.trim()).filter(t => t && /^E2E Many \d{3}$/.test(t)))]));
    await expect(page.getByText('(14)')).toBeVisible();
    expect(await titles()).toHaveLength(12);
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();

    await page.getByLabel('Sort by').selectOption('price-asc');
    await expect.poll(async () => (await titles())[0]).toBe('E2E Many 003');
    expect(await titles()).toEqual(['003', '005', '007', '009', '012', '019', '025', '028', '031', '038', '044', '055'].map(n => `E2E Many ${n}`));
    await page.getByRole('button', { name: 'Page 2' }).click();
    await expect.poll(async () => (await titles()).length).toBe(2);
    expect(await titles()).toEqual(['E2E Many 060', 'E2E Many 070']);
    await expect(page.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
    await page.getByLabel('Sort by').selectOption('price-desc');
    await expect.poll(async () => (await titles())[0]).toBe('E2E Many 070'); // back on page 1 with the new order
    await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });
});

test.describe('blog', () => {
  test('articles have their own addresses, titles and a friendly not-found', async ({ page }) => {
    const id = (await db.query(`INSERT INTO articles (category, title, imglink, imgalt, author, content) VALUES ('News','E2E Article One','/favicon.ico','','Tester','First paragraph.

Second paragraph of the article.') RETURNING article_id`)).rows[0].article_id;
    await page.goto('/blog');
    await expect(page.getByRole('heading', { name: 'Blog', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'E2E Article One' }).last().click();
    await expect(page).toHaveURL(new RegExp(`/blog/${id}$`));
    await expect(page.getByRole('heading', { name: 'E2E Article One', level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(/E2E Article One/);
    await expect(page.getByText('Second paragraph of the article.')).toBeVisible();
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
    expect(ld).toMatchObject({ '@type': 'Article', headline: 'E2E Article One' });
    await page.goto('/blog/99999999');
    await expect(page.getByRole('heading', { name: 'Article not found' })).toBeVisible();
    expect((await page.request.get('/sitemap.xml').then(r => r.text()))).toContain(`/blog/${id}</loc>`);
  });
});

test.describe('site basics', () => {
  test('unknown pages get a helpful 404, and every page has its own tab title', async ({ page }) => {
    const res = await page.goto('/this-page-does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /can.t find that page/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the store' })).toBeVisible();
    for (const [path, title] of [['/about', 'About us | '], ['/contact', 'Contact us | '], ['/faq', 'Frequently asked questions | '], ['/sign-in', 'Sign in | '], ['/policy/privacypolicy', 'Privacy policy | '], ['/categories/men', 'Men | ']] as const) {
      await page.goto(path);
      expect(await page.title(), path).toContain(title);
    }
    await page.goto('/search/blue%20shirt');
    expect(await page.title()).toContain('Search: blue shirt');
  });

  test('no placeholder or fake contact details anywhere customers read', async ({ page }) => {
    const fake = ['[Your', 'Your Company Name', '123 Your Street', 'yourwebsite.com', 'Beaver Dams', '(607) 936-8058', 'Lorem ipsum', 'Example@Gmail', '1234@gmail.com', '(123) 456-7890'];
    for (const path of ['/', '/about', '/contact', '/our-services', '/policy', '/policy/privacypolicy', '/policy/terms&conditions', '/policy/refund&cancellation', '/faq', '/securepayment']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      const text = await page.locator('body').innerText();
      for (const f of fake) expect(text, `${path} contains "${f}"`).not.toContain(f);
    }
  });

  test('the FAQ answers real questions and is linked from the footer and contact page', async ({ page }) => {
    await page.goto('/contact');
    await page.getByRole('link', { name: 'FAQ' }).first().click();
    await expect(page).toHaveURL(/\/faq$/);
    await page.getByText('Do I need an account to buy?').click();
    await expect(page.getByText(/check out as a guest/)).toBeVisible();
    await page.goto('/about');
    await expect(page.getByRole('link', { name: 'FAQ' }).last()).toHaveAttribute('href', '/faq');
  });

  test('apart from the store owner\'s own product photos, no page loads images from third-party sites', async ({ page }) => {
    const productHosts = new Set((await db.query(`SELECT imglink FROM productimages WHERE imglink ~ '^https?://'`)).rows.map(r => new URL(r.imglink).hostname));
    const external = new Set<string>();
    page.on('request', r => {
      if (r.resourceType() !== 'image') return;
      const u = new URL(r.url());
      if (['localhost', '127.0.0.1'].includes(u.hostname) || u.hostname.endsWith('stripe.com') || productHosts.has(u.hostname)) return;
      external.add(r.url().slice(0, 100));
    });
    for (const path of ['/', '/about', '/sign-in', '/sign-up', '/our-services', '/securepayment', '/contact', '/blog', '/categories/men']) { await page.goto(path); await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {}); }
    expect([...external]).toEqual([]);
  });
});

test.describe('accessibility: names and labels', () => {
  const audit = (page: Page) => page.evaluate(() => {
    const vis = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el as HTMLElement).visibility !== 'hidden' && (el as any).checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true }); };
    const name = (el: Element) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el as HTMLElement).innerText || el.getAttribute('title') || el.querySelector('img')?.getAttribute('alt') || '').trim();
    const bad: string[] = [];
    document.querySelectorAll('button,a[href],[role=button]').forEach(e => { if (vis(e) && !name(e)) bad.push('no name: ' + e.outerHTML.slice(0, 90)); });
    document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(e => { const i = e as HTMLInputElement; if (vis(e) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !i.labels?.length && !e.closest('label')) bad.push('unlabelled: ' + e.outerHTML.slice(0, 90)); });
    document.querySelectorAll('img').forEach(i => { if (vis(i) && !i.hasAttribute('alt')) bad.push('no alt: ' + i.outerHTML.slice(0, 90)); });
    if (!document.querySelector('h1')) bad.push('no h1');
    return bad;
  });

  for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`${name}: key pages have no unnamed controls, unlabelled fields or missing alt text`, async ({ browser }) => {
      test.setTimeout(120_000);
      const prod = (await db.query(`SELECT productid FROM products WHERE archived_at IS NULL AND productid IN (SELECT productid FROM productimages) ORDER BY productid LIMIT 1`)).rows[0].productid;
      const ctx = await browser.newContext({ viewport, baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
      const problems: string[] = [];
      for (const path of ['/', '/about', '/contact', '/sign-in', '/sign-up', '/forgot-password', '/blog', '/faq', '/our-services', `/product/${prod}`, '/search/shirt', '/categories/men']) {
        const page = await ctx.newPage();
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(400);
        for (const b of await audit(page)) problems.push(`${path} -> ${b}`);
        await page.close();
      }
      await ctx.close();
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
});

test.describe('admin: product editor, customers, messages and exports', () => {
  test('edit everything about a product after creating it', async ({ page, context }) => {
    const p = await seedProduct({ price: 20, stock: 4 });
    await loginAs(context, admin);
    await page.goto(`/admin/products/${p.productid}`);
    await expect(page.getByRole('heading', { name: `Edit product #${p.productid}` })).toBeVisible();

    await page.getByLabel('Description', { exact: true }).fill('A much better description.');
    await page.getByLabel('Tags').fill('fresh,new');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByRole('status')).toContainText('Details saved');
    expect((await db.query(`SELECT description, tags FROM products WHERE productid = $1`, [p.productid])).rows[0]).toEqual({ description: 'A much better description.', tags: 'fresh,new' });

    await page.getByLabel('Selling price').fill('17.5');
    await page.getByRole('button', { name: 'Save price & title' }).click();
    await expect(page.getByRole('status')).toContainText('Price and title saved');
    await page.getByLabel('Adjust stock (+/-)').fill('6');
    await page.getByRole('button', { name: 'Apply stock change' }).click();
    await expect(page.getByRole('status')).toContainText('Stock adjusted');
    expect((await db.query(`SELECT discount, stock FROM products WHERE productid = $1`, [p.productid])).rows[0]).toMatchObject({ stock: 10 });

    await page.getByLabel('New image link').fill('https://cdn.example.com/second.png');
    await page.getByLabel('New image description').fill('Second view');
    await page.getByRole('button', { name: 'Add image' }).click();
    await expect(page.getByRole('status')).toContainText('Image added');
    await page.getByRole('button', { name: 'Make main' }).click();
    await expect(page.getByRole('status')).toContainText('Main image changed');
    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Remove' }).first().click();
    await expect(page.getByRole('status')).toContainText('Image removed');
    page.once('dialog', d => d.accept());
    await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(alert(page)).toContainText(/at least one image/i);

    await page.getByLabel('New colour name').fill('Teal');
    await page.getByLabel('New colour CSS class').fill('bg-teal-500');
    await page.getByRole('button', { name: 'Add', exact: true }).first().click();
    await expect(page.getByRole('status')).toContainText('Colour added');
    await page.getByLabel('New size name').fill('XXL');
    await page.getByRole('button', { name: 'Add', exact: true }).last().click();
    await expect(page.getByRole('status')).toContainText('Size added');
    const xxl = page.getByRole('listitem').filter({ hasText: 'XXL' });
    await xxl.getByLabel('Available').uncheck();
    await expect(page.getByRole('status')).toContainText('XXL unavailable');
    page.once('dialog', d => d.accept());
    await xxl.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('status')).toContainText('Size removed');
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM productsizes WHERE productid = $1 AND sizename = 'XXL'`, [p.productid])).rows[0].n).toBe(0);

    // a size that a customer has already ordered is protected
    await placeCodOrder(await seedUser('customer'), p);
    page.once('dialog', d => d.accept());
    await page.getByRole('listitem').filter({ hasText: 'M' }).getByRole('button', { name: 'Delete' }).first().click();
    await expect(alert(page)).toContainText(/past orders/i);
  });

  test('customers are listed with their spend, and opening one shows their orders', async ({ page, context }) => {
    const c = await seedUser('customer');
    await placeCodOrder(c, await seedProduct({ price: 25 }));
    await loginAs(context, admin);
    await page.goto('/admin/customers');
    await page.getByLabel('Search customers').fill(c.email);
    await page.getByRole('button', { name: 'Search' }).click();
    const row = page.getByRole('row').filter({ hasText: c.email });
    await expect(row).toContainText('$45.00'); // 25 + 5 shipping + 15 COD fee
    await expect(row).toContainText('Confirmed');
    await row.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/admin\/orders\?q=/);
    await expect(page.getByLabel('Search orders')).toHaveValue(c.email);
    await expect(page.getByRole('row').filter({ hasText: c.email })).toHaveCount(1);
  });

  test('CSV exports download for admins, neutralise spreadsheet formulas, and are closed to everyone else', async ({ page, context, browser }) => {
    const c = await seedUser('customer');
    await db.query(`UPDATE users SET username = '=HYPERLINK("http://evil","x")' WHERE userid = $1`, [c.userid]);
    await placeCodOrder(c, await seedProduct());
    await loginAs(context, admin);
    await page.goto('/admin/orders');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^orders-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = fs.readFileSync(await dl.path() as string, 'utf8');
    expect(csv).toContain('order_id,placed_at,status');
    expect(csv).toContain(c.email);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(csv).toContain(`'=HYPERLINK(`);

    const base = { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' };
    const customerCtx = await browser.newContext(base); await loginAs(customerCtx, c);
    expect((await customerCtx.request.get('/admin/export/customers')).status()).toBe(403);
    const anon = await browser.newContext(base);
    expect((await anon.request.get('/admin/export/orders')).status()).toBe(401);
    expect((await context.request.get('/admin/export/nonsense')).status()).toBe(404);
    expect((await context.request.get('/admin/export/customers')).headers()['content-type']).toContain('text/csv');
    await Promise.all([customerCtx.close(), anon.close()]);
  });
});
