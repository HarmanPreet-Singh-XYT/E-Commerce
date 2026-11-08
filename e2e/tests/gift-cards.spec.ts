import { expect, test, type Page } from '@playwright/test';
import { cleanup, db, giftBalance, loginAs, seedGiftCard, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => { await cleanup(); });

const checkoutUrl = (p: { productid: number; sizeid: number; colorid: number }) => `/checkout/${p.productid}/${p.sizeid}/${p.colorid}`;

test.describe('paying with a gift card', () => {
  test('a smaller card comes off the total and the rest is still due', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ price: 50 });
    const gift = await seedGiftCard(20);
    await loginAs(context, buyer);
    await page.goto(checkoutUrl(product));
    await page.getByLabel('Payment on delivery').check();

    await page.getByLabel('Have a gift card?').fill('NOT-A-REAL-CARD');
    await page.getByRole('button', { name: 'Apply gift card' }).click();
    await expect(alert(page)).toContainText(/not found/i);

    await page.getByLabel('Have a gift card?').fill(gift.code.toLowerCase());
    await page.getByRole('button', { name: 'Apply gift card' }).click();
    await expect(page.getByRole('status')).toContainText('$20.00 off this order');
    await expect(page.locator('dl', { hasText: 'Gift card' }).last()).toContainText('-$20.00');
    await expect(page.locator('dl', { hasText: 'To pay now' })).toContainText('$50.00'); // 50 + 5 shipping + 15 COD fee - 20

    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());
    const row = (await db.query(`SELECT totalamount, gift_card_amount FROM orders WHERE orderid = $1`, [orderid])).rows[0];
    expect(Number(row.totalamount)).toBe(70);
    expect(Number(row.gift_card_amount)).toBe(20);
    expect(await giftBalance(gift.cardid)).toBe(0);
  });

  test('a card that covers everything needs no card or cash', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ price: 50 });
    const gift = await seedGiftCard(200);
    await loginAs(context, buyer);
    await page.goto(checkoutUrl(product));

    await page.getByLabel('Have a gift card?').fill(gift.code);
    await page.getByRole('button', { name: 'Apply gift card' }).click();
    await expect(page.getByRole('status')).toContainText('covers your whole order');
    await expect(page.locator('dl', { hasText: 'To pay now' })).toContainText('$0.00');

    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+/);
    const orderid = Number(page.url().split('/').pop());
    const pay = (await db.query(`SELECT paymentmethod, paymentstatus FROM payments WHERE orderid = $1`, [orderid])).rows[0];
    expect(pay).toEqual({ paymentmethod: 'Gift Card', paymentstatus: 'Confirmed' });
    expect(await giftBalance(gift.cardid)).toBe(145); // 200 - (50 + 5 shipping)
  });

  test('removing the card puts the full total back', async ({ page, context }) => {
    const buyer = await seedUser('customer');
    const product = await seedProduct({ price: 50 });
    const gift = await seedGiftCard(20);
    await loginAs(context, buyer);
    await page.goto(checkoutUrl(product));
    await page.getByLabel('Payment on delivery').check();
    await page.getByLabel('Have a gift card?').fill(gift.code);
    await page.getByRole('button', { name: 'Apply gift card' }).click();
    await expect(page.locator('dl', { hasText: 'To pay now' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove gift card' }).click();
    await expect(page.locator('dl', { hasText: 'To pay now' })).toHaveCount(0);
    expect(await giftBalance(gift.cardid)).toBe(20);
  });
});

test.describe('admin gift cards', () => {
  test('issue a card, see its code once, then disable it', async ({ page, context }) => {
    await loginAs(context, admin);
    await page.goto('/admin/gift-cards');
    await page.getByLabel('Name').fill('E2E promo');
    await page.getByLabel('Amount ($)').fill('40');
    await page.getByRole('button', { name: 'Create gift card' }).click();
    const note = page.getByRole('status');
    await expect(note).toContainText(/Its code is GC-/);
    const code = (await note.innerText()).match(/GC-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/)![0];

    const row = page.getByRole('row').filter({ hasText: code });
    await expect(row).toContainText('$40.00');
    await row.getByRole('button', { name: 'Disable' }).click();
    await expect(row).toContainText('Disabled');
    const state = (await db.query(`SELECT status FROM giftcards WHERE cardcode = $1`, [code])).rows[0];
    expect(state.status).toBe('Disabled');
  });
});
