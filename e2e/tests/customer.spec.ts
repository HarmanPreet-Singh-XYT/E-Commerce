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

test.describe('my order', () => {
  test('shows progress and lets me cancel before it ships', async ({ page, context }) => {
    const product = await seedProduct({ stock: 5 });
    const orderid = await placeCodOrder(customer, product);
    await loginAs(context, customer);
    await page.goto(`/order-detail/${orderid}`);

    await expect(page.getByRole('heading', { name: 'Order Progress' })).toBeVisible();
    await expect(page.locator('ol li').filter({ hasText: 'Confirmed' })).toBeVisible();

    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByRole('status')).toHaveText('Your order was cancelled.');
    await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
    expect(await orderStatus(orderid)).toBe('Cancelled');
    expect(await stockOf(product.productid)).toBe(5);
  });

  test('cannot cancel once the order has shipped', async ({ page, context }) => {
    const product = await seedProduct();
    const orderid = await placeCodOrder(customer, product);
    await adminApi(admin, `/orders/${orderid}/status`, { status: 'Shipped' }, 'PATCH');
    await loginAs(context, customer);
    await page.goto(`/order-detail/${orderid}`);
    await expect(page.getByRole('heading', { name: 'Order Progress' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  });

  test('requests a return after delivery, with a reason', async ({ page, context }) => {
    const product = await seedProduct();
    const orderid = await placeCodOrder(customer, product);
    await deliver(admin, orderid);
    await loginAs(context, customer);
    await page.goto(`/order-detail/${orderid}`);

    await page.getByRole('button', { name: 'Return items' }).click();
    const submit = page.getByRole('button', { name: 'Submit return request' });
    await expect(submit).toBeDisabled();
    await page.getByLabel('Why are you returning this order?').fill('Wrong colour');
    await submit.click();
    await expect(page.getByRole('status')).toContainText('Return requested');
    await expect(page.getByText('Return status:')).toContainText('Requested');
    await expect(page.getByRole('button', { name: 'Return items' })).toHaveCount(0);
  });

  test("another customer cannot see my order", async ({ page, context }) => {
    const product = await seedProduct();
    const orderid = await placeCodOrder(customer, product);
    const stranger = await seedUser('customer', false);
    await loginAs(context, stranger);
    await page.goto(`/order-detail/${orderid}`);
    // Wait for the real "not found" state first, so the absence checks below can't pass on a half-loaded page.
    await expect(page.getByText("Sorry, we can't find the order")).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Order Progress' })).toHaveCount(0);
    await expect(page.getByText(customer.email)).toHaveCount(0);
  });

  test('a multi-item order lists every item and the stored total', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const a = await seedProduct({ price: 10 });
    const b = await seedProduct({ price: 20 });
    for (const [p, q] of [[a, 1], [b, 2]] as const) {
      await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,$3,$4,$5)`, [buyer.userid, p.productid, q, p.sizeid, p.colorid]);
    }
    const placed = await api('/api/cart-payment-on-delivery/create-order', { userID: buyer.userid });
    expect(placed.status).toBe(200);
    await loginAs(context, buyer);
    await page.goto(`/order-detail/${placed.data.orderid}`);
    await expect(page.getByText('Items in this order')).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(a.title) })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(b.title) })).toBeVisible();
    // (10 + 2*20) + $5 shipping + $15 COD fee
    await expect(page.getByText('$70.00').last()).toBeVisible();
  });
});

test.describe('checkout', () => {
  test('applies a coupon, shows the server total, and places a pay-on-delivery order', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ price: 100 });
    const code = `E2EPAY${Date.now().toString(36).toUpperCase()}`;
    await adminApi(admin, '/coupons', { code, discountpercentage: 20, is_public: true });
    await loginAs(context, buyer);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);

    await page.getByLabel('Payment on delivery').check();
    await expect(page.getByText('Total').last()).toBeVisible();
    await page.getByPlaceholder('Enter code').fill('NOT-A-CODE');
    await page.getByRole('button', { name: 'Apply promo code' }).click();
    await expect(alert(page)).toContainText(/not found/i);

    await page.getByPlaceholder('Enter code').fill(code.toLowerCase());
    await page.getByRole('button', { name: 'Apply promo code' }).click();
    await expect(page.getByRole('status')).toContainText(`${code} applied: you save $20.00`);
    await expect(page.getByText(`Coupon (${code})`)).toBeVisible();
    // 100 - 20 + 5 shipping + 15 COD fee
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('$100.00');

    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());
    const row = (await db.query(`SELECT totalamount, discount_amount, coupon_code FROM orders WHERE orderid = $1`, [orderid])).rows[0];
    expect(Number(row.totalamount)).toBe(100);
    expect(Number(row.discount_amount)).toBe(20);
    expect(row.coupon_code).toBe(code);

    // Used coupons cannot be reused.
    const again = await api('/api/coupon/validate', { userid: buyer.userid, code, subtotal: 100 });
    expect(again.status).toBe(422);
  });

  test('removing a coupon restores the original total', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ price: 50 });
    const code = `E2ERM${Date.now().toString(36).toUpperCase()}`;
    await adminApi(admin, '/coupons', { code, discountpercentage: 10, is_public: true });
    await loginAs(context, buyer);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await page.getByPlaceholder('Enter code').fill(code);
    await page.getByRole('button', { name: 'Apply promo code' }).click();
    await expect(page.getByText(`Coupon (${code})`)).toBeVisible();
    await page.getByRole('button', { name: 'Remove promo code' }).click();
    await expect(page.getByText(`Coupon (${code})`)).toHaveCount(0);
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('$70.00'); // 50 + 5 + 15
  });
});
