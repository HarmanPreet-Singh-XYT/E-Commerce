import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, deliver, loginAs, orderStatus, placeCodOrder, seedProduct, seedUser, stockOf, type TestUser } from './support';

// Next.js injects its own role=alert route announcer; target the app's notices only.
const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

let admin: TestUser;
let customer: TestUser;

test.beforeAll(async () => {
  admin = await seedUser('admin', false);
  customer = await seedUser('customer');
});
test.afterAll(async () => { await cleanup(); });

test.describe('access control', () => {
  test('anonymous visitors are sent to sign in', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test('customers are told the area is admin-only, on every admin page', async ({ page, context }) => {
    await loginAs(context, customer);
    for (const path of ['/admin', '/admin/orders', '/admin/products', '/admin/returns', '/admin/coupons']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'Admins only' })).toBeVisible();
    }
  });

  test('admins see the dashboard with live numbers', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    for (const label of ['Net revenue', 'Orders by status', 'Low stock', 'Top sellers', 'Open returns']) {
      await expect(page.getByText(label, { exact: false }).first()).toBeVisible();
    }
  });
});

test.describe('orders', () => {
  test('search, open, ship with tracking, then deliver', async ({ page, context }) => {
    const product = await seedProduct();
    const orderid = await placeCodOrder(customer, product);
    await loginAs(context, admin);

    await page.goto('/admin/orders');
    await page.getByLabel('Search orders').fill(customer.email);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByRole('link', { name: `#${orderid}` }).click();

    await expect(page.getByRole('heading', { name: `Order #${orderid}` })).toBeVisible();
    await page.getByLabel('Tracking number').fill('TRK-E2E-777');
    await page.getByRole('button', { name: 'Mark shipped' }).click();
    await expect(page.getByRole('status')).toHaveText('Order marked Shipped');
    await expect(page.getByText('TRK-E2E-777')).toBeVisible();
    expect(await orderStatus(orderid)).toBe('Shipped');

    await page.getByRole('button', { name: 'Mark delivered' }).click();
    await expect(page.getByRole('status')).toHaveText('Order marked Delivered');
    await expect(page.getByText('No further actions')).toBeVisible();
    expect(await orderStatus(orderid)).toBe('Delivered');
    // The history panel recorded every step.
    for (const s of ['Confirmed', 'Shipped', 'Delivered']) await expect(page.locator('ol li').filter({ hasText: s }).first()).toBeVisible();
  });

  test('cancelling restores stock after a confirmation prompt', async ({ page, context }) => {
    const product = await seedProduct({ stock: 5 });
    const orderid = await placeCodOrder(customer, product);
    expect(await stockOf(product.productid)).toBe(4);
    await loginAs(context, admin);
    await page.goto(`/admin/orders/${orderid}`);

    page.once('dialog', d => { expect(d.message()).toMatch(/cancel this order/i); d.dismiss(); });
    await page.getByRole('button', { name: 'Cancel order' }).click();
    expect(await orderStatus(orderid)).toBe('Confirmed'); // dismissed: nothing happened

    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByRole('status')).toHaveText('Order marked Cancelled');
    expect(await orderStatus(orderid)).toBe('Cancelled');
    expect(await stockOf(product.productid)).toBe(5);
  });

  test('the status filter narrows the list', async ({ page, context }) => {
    const product = await seedProduct();
    const orderid = await placeCodOrder(customer, product);
    await adminApi(admin, `/orders/${orderid}/status`, { status: 'Processing' }, 'PATCH');
    await loginAs(context, admin);
    await page.goto('/admin/orders');
    await page.getByLabel('Filter by status').selectOption('Processing');
    await expect(page.getByRole('link', { name: `#${orderid}` })).toBeVisible();
    await page.getByLabel('Filter by status').selectOption('Delivered');
    await expect(page.getByRole('link', { name: `#${orderid}` })).toHaveCount(0);
  });

  test('an unknown order shows a not-found message, not a crash', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/orders/987654321');
    await expect(page.getByText('Order not found')).toBeVisible();
  });
});

test.describe('products and stock', () => {
  test('adjusts stock, refuses to go below zero, and updates the price', async ({ page, context }) => {
    const product = await seedProduct({ stock: 3, price: 25 });
    await loginAs(context, admin);
    await page.goto('/admin/products');
    await page.getByLabel('Search products').fill(product.title);
    await page.getByRole('button', { name: 'Search' }).click();
    const row = page.getByRole('row').filter({ hasText: product.title });

    await row.getByLabel(`Stock change for ${product.title}`).fill('7');
    await row.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('status')).toContainText('Stock adjusted');
    await expect(row.getByRole('cell', { name: '10', exact: true })).toBeVisible();
    expect(await stockOf(product.productid)).toBe(10);

    await row.getByLabel(`Stock change for ${product.title}`).fill('-11');
    await row.getByRole('button', { name: 'Apply' }).click();
    await expect(alert(page)).toContainText('below zero');
    expect(await stockOf(product.productid)).toBe(10);

    await row.getByLabel(`Selling price for ${product.title}`).fill('19.5');
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('Price updated');
    const price = (await db.query(`SELECT discount FROM products WHERE productid = $1`, [product.productid])).rows[0].discount;
    expect(Number(price)).toBe(19.5);
  });

  test('the low-stock filter finds products running out', async ({ page, context }) => {
    const low = await seedProduct({ stock: 2 });
    await loginAs(context, admin);
    await page.goto('/admin/products');
    await page.getByLabel('Search products').fill(low.title);
    await page.getByLabel('Low stock only').check();
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('row').filter({ hasText: low.title })).toBeVisible();
  });
});

test.describe('coupons', () => {
  test('create, see it listed, then disable it', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/coupons');
    const code = `E2E${Date.now().toString(36).toUpperCase()}`;
    await page.getByLabel('Code').fill(code);
    await page.getByLabel('Discount %').fill('15');
    await page.getByLabel('Max discount ($)').fill('30');
    await page.getByRole('button', { name: 'Create coupon' }).click();
    await expect(page.getByRole('status')).toContainText(`Coupon ${code} created`);

    const row = page.getByRole('row').filter({ hasText: code });
    await expect(row).toContainText('15%');
    await expect(row).toContainText('max $30.00');
    await row.getByRole('button', { name: 'Disable' }).click();
    await expect(row).toContainText('Disabled');

    const check = await api('/api/coupon/validate', { userid: customer.userid, code, subtotal: 100 });
    expect(check.status).toBe(422);
  });

  test('a duplicate code is rejected with a clear message', async ({ page, context }) => {
    await loginAs(context, admin);
    const code = `E2EDUP${Date.now().toString(36).toUpperCase()}`;
    await adminApi(admin, '/coupons', { code, discountpercentage: 5 });
    await page.goto('/admin/coupons');
    await page.getByLabel('Code').fill(code);
    await page.getByRole('button', { name: 'Create coupon' }).click();
    await expect(alert(page)).toContainText('already exists');
  });
});

test.describe('returns', () => {
  test('approve, receive and refund a return; stock comes back', async ({ page, context }) => {
    const product = await seedProduct({ stock: 5 });
    const orderid = await placeCodOrder(customer, product);
    await deliver(admin, orderid);
    expect(await stockOf(product.productid)).toBe(4);
    const ret = await api('/api/user/returns', { orderID: orderid, reason: 'Does not fit' }, { token: customer.token });
    expect(ret.status).toBe(201);

    await loginAs(context, admin);
    await page.goto('/admin/returns');
    const card = page.locator('section').filter({ hasText: `Return #${ret.data.returnid}` });
    await expect(card).toContainText('Does not fit');

    await card.getByLabel(`Note for return ${ret.data.returnid}`).fill('Send it back please');
    await card.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('status')).toContainText('marked Approved');
    await card.getByRole('button', { name: 'Mark received' }).click();
    await expect(page.getByRole('status')).toContainText('marked Received');

    page.once('dialog', d => d.accept());
    await card.getByRole('button', { name: 'Refund & restock' }).click();
    await expect(page.getByRole('status')).toContainText('marked Refunded');
    expect(await orderStatus(orderid)).toBe('Refunded');
    expect(await stockOf(product.productid)).toBe(5);
  });
});
