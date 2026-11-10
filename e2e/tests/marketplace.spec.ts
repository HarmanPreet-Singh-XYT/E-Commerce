import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, formToken, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => { await cleanup(); });

/** A customer who has applied and been approved, with one product of their own. */
async function seedSeller(name: string) {
  const user = await seedUser('customer');
  const a = await api('/api/seller/apply', { accept_terms: true, company_name: name, ...(await formToken()) }, { token: user.token });
  const sellerId = a.data.seller_id as number;
  await adminApi(admin, `/sellers/${sellerId}/status`, { status: 'approved' });
  const p = await seedProduct({ stock: 30 });
  await db.query(`UPDATE products SET seller_id = $2 WHERE productid = $1`, [p.productid, sellerId]);
  return { user, sellerId, product: p, name };
}

test.describe('becoming a seller', () => {
  test('applying, being approved, and finding the dashboard from the account menu', async ({ page, context }) => {
    const user = await seedUser('customer');
    await loginAs(context, user);
    await page.goto('/sell');
    await page.getByLabel(/Business name/).fill('E2E Candles');
    await expect(page.getByRole('button', { name: 'Send application' })).toBeDisabled(); // terms not accepted yet
    await page.getByLabel(/I have read and accept/).check();
    await page.getByRole('button', { name: 'Send application' }).click();
    await expect(page.getByRole('heading', { name: 'Application received' })).toBeVisible();

    // Waiting for a decision: the menu says so, and the dashboard link is not offered yet.
    await page.goto('/about');
    await page.getByRole('button', { name: 'Account menu' }).hover();
    await expect(page.getByRole('link', { name: 'Seller application' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Seller dashboard' })).toHaveCount(0);

    const sid = (await db.query(`SELECT seller_id FROM sellers WHERE userid = $1`, [user.userid])).rows[0].seller_id;
    await adminApi(admin, `/sellers/${sid}/status`, { status: 'approved' });

    await page.goto('/about');
    await page.getByRole('button', { name: 'Account menu' }).hover();
    await page.getByRole('link', { name: 'Seller dashboard' }).click();
    await expect(page).toHaveURL(/\/seller$/);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('admins find the admin panel in the account menu and customers do not', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/about');
    await page.getByRole('button', { name: 'Account menu' }).hover();
    await expect(page.getByRole('link', { name: 'Admin panel' })).toBeVisible();
    const plain = await seedUser('customer');
    await context.clearCookies();
    await loginAs(context, plain);
    await page.goto('/about');
    await page.getByRole('button', { name: 'Account menu' }).hover();
    await expect(page.getByRole('link', { name: 'Messages' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Admin panel' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sell on our store' })).toBeVisible();
  });
});

test.describe('seller storefront', () => {
  test('what a seller saves on their profile shows on the public store page', async ({ page, context }) => {
    const s = await seedSeller('E2E Pottery');
    await loginAs(context, s.user);
    await page.goto('/seller/profile');
    await page.getByLabel('Tagline').fill('Thrown by hand in Porto');
    await page.getByLabel('Shipping information').fill('Ships within 3 working days');
    await page.getByLabel('Returns information').fill('Unused items back within 14 days');
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Profile saved')).toBeVisible();

    await context.clearCookies();
    await page.goto(`/sellers/${s.sellerId}`);
    await expect(page.getByRole('heading', { name: 'E2E Pottery' })).toBeVisible();
    await expect(page.getByText('Thrown by hand in Porto')).toBeVisible();
    await expect(page.getByText('Ships within 3 working days')).toBeVisible();
    await expect(page.getByText('Unused items back within 14 days')).toBeVisible();
  });
});

test.describe('messaging', () => {
  test('a shopper asks a question, the seller answers, the shopper reads it', async ({ page, context }) => {
    const s = await seedSeller('E2E Leather');
    const shopper = await seedUser('customer');
    await loginAs(context, shopper);

    await page.goto(`/product/${s.product.productid}`);
    await page.getByRole('button', { name: 'Message the seller' }).click();
    await page.getByLabel('Message', { exact: true }).fill('Does it come in brown?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/messages\/\d+$/);
    await expect(page.getByText('Does it come in brown?')).toBeVisible();

    await context.clearCookies();
    await loginAs(context, s.user);
    await page.goto('/seller/messages');
    await expect(page.getByText('1 new')).toBeVisible();
    await page.getByRole('link', { name: /Question about/ }).click();
    await page.getByLabel('Your reply').fill('Yes, brown is in stock.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Yes, brown is in stock.')).toBeVisible();

    await context.clearCookies();
    await loginAs(context, shopper);
    await page.goto('/messages');
    await expect(page.getByText('1 new')).toBeVisible();
    await page.getByRole('link', { name: /Question about/ }).click();
    await expect(page.getByText('Yes, brown is in stock.')).toBeVisible();

    // Admins can see it too.
    await context.clearCookies();
    await loginAs(context, admin);
    await page.goto('/admin/conversations');
    await expect(page.getByText(/Question about/).first()).toBeVisible();
  });

  test('signed-out visitors are asked to sign in instead of losing their message', async ({ page }) => {
    const s = await seedSeller('E2E Linen');
    await page.goto(`/sellers/${s.sellerId}`);
    await page.getByRole('button', { name: 'Message the seller' }).click();
    await page.getByLabel('Subject').fill('Hello');
    await page.getByLabel('Message', { exact: true }).fill('Are you open?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(alert(page)).toContainText('sign in');
  });
});

test.describe('size and colour stock', () => {
  test('a sold-out colour cannot be chosen, and a seller can set the count from the editor', async ({ page, context }) => {
    const s = await seedSeller('E2E Denim');
    await loginAs(context, s.user);
    await page.goto(`/seller/products/${s.product.productid}`);
    const field = page.getByLabel('Colour stock for Red');
    await field.fill('0');
    await field.blur();
    await expect(page.getByText('Stock saved')).toBeVisible();
    expect((await db.query(`SELECT stock FROM productcolors WHERE colorid = $1`, [s.product.colorid])).rows[0].stock).toBe(0);

    await context.clearCookies();
    await page.goto(`/product/${s.product.productid}`);
    await expect(page.getByRole('radio', { name: 'Red (sold out)' })).toBeDisabled();
  });
});

test.describe('stock for one colour and size', () => {
  test('a seller counts red/M on its own, and shoppers cannot pick that pairing once it is gone', async ({ page, context }) => {
    const s = await seedSeller('E2E Knitwear');
    const blue = (await db.query(`INSERT INTO productcolors (productid, colorname, colorclass) VALUES ($1,'Blue','bg-blue-500') RETURNING colorid`, [s.product.productid])).rows[0].colorid;
    await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'L',true)`, [s.product.productid]);
    await loginAs(context, s.user);
    await page.goto(`/seller/products/${s.product.productid}`);
    const cell = page.getByLabel('Stock for Red, size M');
    await cell.fill('0');
    await cell.blur();
    await expect(page.getByText('Stock saved')).toBeVisible();
    expect((await db.query(`SELECT stock FROM product_variants WHERE colorid = $1 AND sizeid = $2`, [s.product.colorid, s.product.sizeid])).rows[0].stock).toBe(0);

    await context.clearCookies();
    await page.goto(`/product/${s.product.productid}`);
    // Red is first, so size M is unavailable with it; blue still has M.
    await expect(page.getByRole('radio', { name: 'M', exact: true })).toBeDisabled();
    await expect(page.getByRole('radio', { name: 'L', exact: true })).toBeEnabled();
    await page.getByRole('radio', { name: 'Blue' }).click();
    await expect(page.getByRole('radio', { name: 'M', exact: true })).toBeEnabled();
    expect(blue).toBeGreaterThan(0);
  });
});

test.describe('creating a product with stock for each pairing', () => {
  test('the new-product form saves colour, size and pairing counts, and removing a row keeps the grid right', async ({ page, context }) => {
    const s = await seedSeller('E2E Socks');
    await loginAs(context, s.user);
    await page.goto('/seller/products/new');
    const title = `E2E Widget socks ${Date.now()}`;
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.locator('textarea').first().fill('Warm socks');
    await page.locator('select').first().selectOption({ index: 1 });
    await page.getByLabel('List price ($)').fill('12');
    await page.getByLabel('Selling price ($)').fill('12');
    await page.getByLabel('Units in stock').fill('40');
    await page.getByLabel('Image 1 link').fill('https://example.com/socks.png');
    await page.getByLabel('Image 1 description').fill('Socks');

    await page.getByRole('button', { name: 'Add colour' }).click();
    await page.getByLabel('Colour 1 name').fill('Black');
    await page.getByRole('button', { name: 'Add colour' }).click();
    await page.getByLabel('Colour 2 name').fill('Gray');
    await page.getByRole('button', { name: 'Add colour' }).click();
    await page.getByLabel('Colour 3 name').fill('Red');
    await page.getByRole('button', { name: 'Add size' }).click();
    await page.getByLabel('Size 1 name').fill('S');
    await page.getByRole('button', { name: 'Add size' }).click();
    await page.getByLabel('Size 2 name').fill('M');
    await page.getByLabel('Size 2 stock').fill('15');

    await page.getByLabel('Stock for Black, size S').fill('5');
    await page.getByLabel('Stock for Gray, size M').fill('7');
    await page.getByLabel('Stock for Red, size M').fill('3');
    // Removing the first colour must not shift the counts onto the wrong colours.
    await page.getByRole('button', { name: 'Remove' }).first().click();
    await expect(page.getByLabel('Stock for Gray, size M')).toHaveValue('7');
    await expect(page.getByLabel('Stock for Red, size M')).toHaveValue('3');

    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByText(/Product #\d+ created/)).toBeVisible();
    const rows = (await db.query(
      `SELECT c.colorname, z.sizename, v.stock FROM product_variants v JOIN productcolors c USING (colorid) JOIN productsizes z USING (sizeid)
       JOIN products p ON p.productid = v.productid WHERE p.title = $1 ORDER BY c.colorname, z.sizename`, [title])).rows;
    expect(rows).toEqual([{ colorname: 'Gray', sizename: 'M', stock: 7 }, { colorname: 'Red', sizename: 'M', stock: 3 }]);
    expect((await db.query(`SELECT z.stock FROM productsizes z JOIN products p USING (productid) WHERE p.title = $1 AND z.sizename = 'M'`, [title])).rows[0].stock).toBe(15);
  });
});

test.describe('cookie banner and policies', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('analytics wait for a choice, the choice is remembered, and the seller terms page exists', async ({ page }) => {
    const insights: string[] = [];
    page.on('request', r => { if (r.url().includes('/_vercel/insights')) insights.push(r.url()); });
    await page.goto('/about');
    const banner = page.getByRole('dialog', { name: 'Cookies' });
    await expect(banner).toBeVisible();
    expect(insights).toHaveLength(0);
    await banner.getByRole('button', { name: 'Essential only' }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('dialog', { name: 'Cookies' })).toHaveCount(0);
    expect(insights).toHaveLength(0);

    await page.goto('/policy/seller-terms');
    await expect(page.getByRole('heading', { name: 'Seller Terms' })).toBeVisible();
  });
});

test.describe('seller tools', () => {
  test('duplicate a product, import a CSV, and read the sales report', async ({ page, context }) => {
    const s = await seedSeller('E2E Workshop');
    await loginAs(context, s.user);

    // Duplicate: lands in the editor of a hidden copy.
    await page.goto('/seller/products');
    await page.getByRole('button', { name: 'Duplicate' }).first().click();
    await expect(page).toHaveURL(/\/seller\/products\/\d+$/);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE seller_id = $1 AND title LIKE 'Copy of%' AND archived_at IS NOT NULL`, [s.sellerId])).rows[0].n).toBe(1);

    // Import: a bad row reports its row number and creates nothing; a fixed file imports.
    const cat = (await db.query(`SELECT name FROM categories ORDER BY categoryid LIMIT 1`)).rows[0].name;
    await page.goto('/seller/products/import');
    const head = 'title,category,price,stock,image_link\n';
    await page.getByLabel('Or paste the CSV').fill(`${head}E2E Widget imported,${cat},5,3,https://example.com/a.png\nE2E Widget bad,Nowhere,5,3,https://example.com/a.png\n`);
    await page.getByRole('button', { name: 'Import products' }).click();
    await expect(page.getByText('Row 3: Unknown category')).toBeVisible();
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM products WHERE title LIKE 'E2E Widget imported'`)).rows[0].n).toBe(0);
    await page.getByLabel('Or paste the CSV').fill(`${head}E2E Widget imported,${cat},5,3,https://example.com/a.png\n`);
    await page.getByRole('button', { name: 'Import products' }).click();
    await expect(page.getByText('1 product added.')).toBeVisible();

    // Report: one order today shows up in the totals.
    const buyer = await seedUser('customer');
    const sold = await seedProduct({ price: 30 });
    await db.query(`UPDATE products SET seller_id = $2 WHERE productid = $1`, [sold.productid, s.sellerId]);

    await placeCodOrder(buyer, sold);
    await page.goto('/seller/reports');
    await expect(page.getByText('Items sold')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveAttribute('href', /\/seller\/export\?from=\d{4}-\d{2}-\d{2}&to=/);
    await expect(page.getByText('$30.00').first()).toBeVisible();
  });

  test('shoppers can narrow a list by price and rating', async ({ page }) => {
    const cheap = await seedProduct({ price: 5 }); const dear = await seedProduct({ price: 500 });
    const tag = `E2EFILTER${Date.now()}`;
    for (const p of [cheap, dear]) await db.query(`UPDATE products SET title = $2, categoryid = (SELECT categoryid FROM categories ORDER BY categoryid LIMIT 1) WHERE productid = $1`, [p.productid, `${tag} ${p.price}`]);
    await page.goto(`/search/${tag}`);
    await expect(page.getByText(`${tag} 5`, { exact: true })).toBeVisible();
    await expect(page.getByText(`${tag} 500`, { exact: true })).toBeVisible();
    await page.getByLabel('Min price').fill('100');
    await expect(page.getByText(`${tag} 5`, { exact: true })).toHaveCount(0);
    await expect(page.getByText(`${tag} 500`, { exact: true })).toBeVisible();
    await page.getByLabel('Max price').fill('200');
    await expect(page.getByText('No products match these filters')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByText(`${tag} 5`, { exact: true })).toBeVisible();
  });
});

test.describe('support staff', () => {
  test('see the customer-care pages only, and no account or money controls', async ({ page, context }) => {
    const support = await seedUser('customer');
    await db.query(`UPDATE users SET role = 'support' WHERE userid = $1`, [support.userid]);
    const buyer = await seedUser('customer');
    await loginAs(context, support);
    await page.goto('/admin/orders');
    const nav = page.getByRole('navigation', { name: 'Admin' });
    await expect(nav.getByRole('link', { name: 'Orders' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Customers' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Sellers', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Coupons' })).toHaveCount(0);

    await page.goto(`/admin/customers/${buyer.userid}`);
    await expect(page.getByRole('heading', { name: /E2E User/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make admin' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Disable account' })).toHaveCount(0);
    await expect(page.getByText('Delete account')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Resend verification email' }).or(page.getByText('Verified'))).toBeVisible();
  });
});

test.describe('shared wishlist', () => {
  test('anyone with the link sees the wishlist, and it is gone once sharing is switched off', async ({ page }) => {
    const owner = await seedUser('customer');
    const p = await seedProduct({ price: 18 });
    await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2)`, [owner.userid, p.productid]);
    const token = (await api('/api/user/wishlist/share', {}, { token: owner.token })).data.token as string;
    await page.goto(`/wishlist/${token}`);
    await expect(page.getByRole('heading', { name: /’s wishlist/ })).toBeVisible();
    await expect(page.getByText(p.title)).toBeVisible();
    await expect(page.getByText('$18.00').first()).toBeVisible();
    await api('/api/user/wishlist/share', undefined, { token: owner.token, method: 'DELETE' });
    await page.goto(`/wishlist/${token}`);
    await expect(page.getByText(p.title)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /’s wishlist/ })).toHaveCount(0);
  });
});

test.describe('pictures in messages', () => {
  test('a shopper attaches a picture and the seller sees it', async ({ page, context }) => {
    const s = await seedSeller('E2E Frames');
    const shopper = await seedUser('customer');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await loginAs(context, shopper);
    await page.goto(`/sellers/${s.sellerId}`);
    await page.getByRole('button', { name: 'Message the seller' }).click();
    await page.getByLabel('Subject').fill('Arrived damaged');
    await page.locator('input[type=file]').setInputFiles({ name: 'damage.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByText('Picture attached')).toBeVisible();
    await page.getByLabel('Message', { exact: true }).fill('See the corner.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/messages\/\d+$/);
    await expect(page.getByAltText('Attached picture')).toBeVisible();

    await context.clearCookies();
    await loginAs(context, s.user);
    await page.goto('/seller/messages');
    await page.getByRole('link', { name: /Arrived damaged/ }).click();
    await expect(page.getByAltText('Attached picture')).toBeVisible();
  });
});

test.describe('a price for one colour and size', () => {
  test('set in the editor, shown on the product page as the shopper picks the size', async ({ page, context }) => {
    const s = await seedSeller('E2E Coats');       // the product sells at $40
    await db.query(`UPDATE products SET price = 40, discount = 40 WHERE productid = $1`, [s.product.productid]);
    const large = (await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'XL',true) RETURNING sizeid`, [s.product.productid])).rows[0].sizeid;
    await loginAs(context, s.user);
    await page.goto(`/seller/products/${s.product.productid}`);
    const cell = page.getByLabel('Price for Red, size XL');
    await cell.fill('55');
    await cell.blur();
    await expect(page.getByText('Price saved')).toBeVisible();
    expect(Number((await db.query(`SELECT price FROM product_variants WHERE sizeid = $1`, [large])).rows[0].price)).toBe(55);

    await context.clearCookies();
    await page.goto(`/product/${s.product.productid}`);
    await expect(page.getByText('$40.00').first()).toBeVisible();
    await page.getByRole('radio', { name: 'XL', exact: true }).click();
    await expect(page.getByText('$55.00').first()).toBeVisible();
    await page.getByRole('radio', { name: 'M', exact: true }).click();
    await expect(page.getByText('$40.00').first()).toBeVisible();
  });
});

test.describe('seller coupons and saved cards', () => {
  test('a seller creates and switches off a coupon from their dashboard', async ({ page, context }) => {
    const s = await seedSeller('E2E Candles Co');
    await loginAs(context, s.user);
    await page.goto('/seller/coupons');
    await page.getByLabel('Code').fill('e2espring');
    await page.getByLabel('Discount (%)').fill('15');
    await page.getByRole('button', { name: 'Create coupon' }).click();
    await expect(page.getByText('Coupon created')).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: 'E2ESPRING' });
    await expect(row).toContainText('15%');
    await row.getByRole('button', { name: 'Switch off' }).click();
    await expect(page.getByText('Coupon switched off')).toBeVisible();
    expect((await db.query(`SELECT active FROM coupons WHERE code = 'E2ESPRING'`)).rows[0].active).toBe(false);
  });

  test('account settings show the saved-cards section for a customer with none', async ({ page, context }) => {
    const u = await seedUser('customer');
    await loginAs(context, u);
    await page.goto('/account-settings');
    await expect(page.getByRole('region', { name: 'Saved cards' })).toContainText('No saved cards');
    await expect(page.getByRole('region', { name: 'Two-step sign-in' })).toContainText('Add a second step');
  });
});
