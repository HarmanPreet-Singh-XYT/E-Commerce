import { expect, test } from '@playwright/test';
import { adminApi, cleanup, db, loginAs, seedGiftCard, seedProduct, seedUser, type TestUser } from './support';

let admin: TestUser;
test.beforeAll(async () => {
  admin = await seedUser('admin', false);
  // Euro at an easy rate: 1 USD = 0.5 EUR.
  await db.query(`UPDATE currencies SET rate = 0.5, enabled = true WHERE code = 'EUR'`);
});
test.afterAll(async () => {
  await db.query(`UPDATE currencies SET enabled = false, rate = 0.92 WHERE code = 'EUR'`);
  await cleanup();
});
// These tests choose a currency themselves; start from a clean slate each time.
test.use({ storageState: { cookies: [], origins: [{ origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000', localStorage: [{ name: 'cookieConsent.v1', value: 'declined' }] }] } });

test.describe('shopping in another currency', () => {
  test('a shopper switches currency, sees converted prices, and the choice sticks', async ({ page }) => {
    const p = await seedProduct({ price: 40 });
    await page.goto(`/product/${p.productid}`);
    await expect(page.getByText('$40.00').first()).toBeVisible();
    await page.locator('select[aria-label=Currency]:visible').first().selectOption('EUR');
    await expect(page.getByText('€20.00').first()).toBeVisible();
    await expect(page.getByText('$40.00')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('€20.00').first()).toBeVisible();
    await page.locator('select[aria-label=Currency]:visible').first().selectOption('USD');
    await expect(page.getByText('$40.00').first()).toBeVisible();
  });

  test('a visitor whose browser language is German is shown euros without choosing', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'de-DE' });
    const page = await ctx.newPage();
    const p = await seedProduct({ price: 40 });
    await page.goto(`/product/${p.productid}`);
    await expect(page.locator('select[aria-label=Currency]:visible').first()).toHaveValue('EUR');
    await expect(page.getByText(/20,00\s*€/).first()).toBeVisible();
    await ctx.close();
  });

  test('cash on delivery in euros: the checkout says so and the order remembers the currency and rate', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const p = await seedProduct({ price: 100 });
    await loginAs(context, buyer);
    await page.addInitScript(() => localStorage.setItem('currency.v1', 'EUR'));
    await page.goto(`/checkout/${p.productid}/${p.sizeid}/${p.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await expect(page.getByRole('note')).toContainText('You pay EUR on delivery');
    // 100 + 5 shipping + 15 COD fee = 120 USD = 60 EUR
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('€60.00');
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());
    const pay = (await db.query(`SELECT currency, fx_rate, amount, charge_minor FROM payments WHERE orderid = $1`, [orderid])).rows[0];
    expect(pay.currency.trim()).toBe('EUR');
    expect(Number(pay.fx_rate)).toBe(0.5);
    expect(Number(pay.amount)).toBe(120);
    expect(Number(pay.charge_minor)).toBe(6000);

    // The order keeps showing euros at the rate it was placed with, even if the shop's rate moves.
    await db.query(`UPDATE currencies SET rate = 0.9 WHERE code = 'EUR'`);
    await page.goto(`/order-detail/${orderid}`);
    await expect(page.getByText('€60.00').first()).toBeVisible();
    await db.query(`UPDATE currencies SET rate = 0.5 WHERE code = 'EUR'`);
  });

  test('the store’s own accounting stays in the store currency', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.addInitScript(() => localStorage.setItem('currency.v1', 'EUR'));
    await page.goto('/admin/orders');
    await expect(page.getByText('€')).toHaveCount(0);
  });
});

test.describe('admin: currencies', () => {
  test('lists them, switches one off and on, and edits a rate', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/currencies');
    const eur = page.getByRole('row').filter({ hasText: 'EUR' });
    await expect(eur).toBeVisible();
    await page.getByLabel('EUR on for shoppers').click();
    await expect(page.getByText('EUR is switched off')).toBeVisible();
    expect((await db.query(`SELECT enabled FROM currencies WHERE code = 'EUR'`)).rows[0].enabled).toBe(false);
    await page.getByLabel('EUR on for shoppers').click();
    await expect(page.getByText('EUR is now offered to shoppers')).toBeVisible();
    await page.getByLabel('Rate for EUR').fill('0.6');
    await eur.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('EUR rate saved')).toBeVisible();
    expect(Number((await db.query(`SELECT rate FROM currencies WHERE code = 'EUR'`)).rows[0].rate)).toBe(0.6);
    await adminApi(admin, '/currencies/EUR', { rate: 0.5 }, 'PUT');
  });
});

test.describe('what the numbers say', () => {
  test.afterEach(async () => { await adminApi(admin, '/settings', { shippingFlat: null, codFee: null, freeShippingThreshold: null }, 'PUT'); });

  test('the free-shipping banner shows the real amount, in the shopper’s currency, and goes away when there is no offer', async ({ page }) => {
    await adminApi(admin, '/settings', { freeShippingThreshold: 80 }, 'PUT');
    await page.goto('/about');
    await expect(page.getByText(/FREE SHIPPING ON ORDERS OVER/)).toContainText('$80.00');
    await page.locator('select[aria-label=Currency]:visible').first().selectOption('EUR');
    await expect(page.getByText(/FREE SHIPPING ON ORDERS OVER/)).toContainText('€40.00');
    await adminApi(admin, '/settings', { freeShippingThreshold: '' }, 'PUT');
    await page.goto('/about');
    await expect(page.getByText(/FREE SHIPPING ON ORDERS OVER/)).toHaveCount(0);
  });

  test('the rows of a euro checkout add up exactly to the total, even where plain rounding would be a cent out', async ({ page, context }) => {
    // 10.01 + 5.01 shipping + 15.01 cash-on-delivery fee at 0.5: each row rounds up (5.01, 2.51, 7.51 = 15.03) but 30.03 * 0.5 = 15.02.
    await adminApi(admin, '/settings', { shippingFlat: 5.01, codFee: 15.01 }, 'PUT');
    const buyer = await seedUser('customer');
    const p = await seedProduct({ price: 10.01 });
    await loginAs(context, buyer);
    await page.addInitScript(() => localStorage.setItem('currency.v1', 'EUR'));
    await page.goto(`/checkout/${p.productid}/${p.sizeid}/${p.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    const row = async (label: string) => {
      const text = await page.locator('dl', { hasText: label }).last().locator('dd').innerText();
      return Math.round(parseFloat(text.replace(/[^0-9.]/g, '')) * 100);
    };
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('€15.02');
    const subtotal = await row('Subtotal'), shipping = await row('Shipping Charge'), fee = await row('Payment Processing Charge'), total = await row('Total');
    expect(total).toBe(1502);
    expect(subtotal + shipping + fee).toBe(total);
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());
    expect(Number((await db.query(`SELECT charge_minor FROM payments WHERE orderid = $1`, [orderid])).rows[0].charge_minor)).toBe(1502);

    // The order page adds up the same way.
    await page.goto(`/order-detail/${orderid}`);
    const detail = async (label: string) => Math.round(parseFloat((await page.locator('div.flex.justify-between', { hasText: label }).last().locator('p').last().innerText()).replace(/[^0-9.]/g, '')) * 100);
    await expect(page.getByText('€15.02').first()).toBeVisible();
    expect(await detail('Subtotal') + await detail('Shipping Charge') + await detail('Payment Processing Charge')).toBe(await detail('Total'));
  });

  test('a gift card is worth a fixed amount of the store currency, with the converted amount as a hint, and the summary adds up', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const p = await seedProduct({ price: 100 });   // 100 + 5 + 15 cash-on-delivery fee = 120 USD = 60 EUR
    const gift = await seedGiftCard(50);           // 50 USD = 25 EUR
    await loginAs(context, buyer);
    await page.addInitScript(() => localStorage.setItem('currency.v1', 'EUR'));
    await page.goto(`/checkout/${p.productid}/${p.sizeid}/${p.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await page.getByLabel('Have a gift card?').fill(gift.code);
    await page.getByRole('button', { name: 'Apply gift card' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Gift card applied' })).toContainText('$50.00 (≈ €25.00)');
    await expect(page.locator('dl', { hasText: 'Gift card' }).last()).toContainText('-€25.00');
    await expect(page.locator('dl', { hasText: 'To pay now' }).last()).toContainText('€35.00');
    await expect(page.locator('dl', { hasText: 'Total' }).first()).toBeVisible();
  });
});
