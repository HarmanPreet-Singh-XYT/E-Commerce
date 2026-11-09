import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, loginAs, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => { await cleanup(); });

/** A customer who has applied and been approved, with one product of their own. */
async function seedSeller(name: string) {
  const user = await seedUser('customer');
  const a = await api('/api/seller/apply', { company_name: name }, { token: user.token });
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
