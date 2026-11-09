import { expect, test, type Page } from '@playwright/test';
import { cleanup, db, loginAs, seedProduct, seedUser } from './support';

test.afterAll(async () => { await cleanup(); });

const addToCart = async (page: Page, productid: number) => {
  await page.goto(`/product/${productid}`);
  const btn = page.getByRole('button', { name: 'ADD TO CART' });
  await btn.click();
  await expect(btn).toBeEnabled(); // spinner gone: the item is in
};
const openCart = async (page: Page) => { await page.getByRole('button', { name: 'Open cart' }).click(); return page.getByRole('dialog'); };
const savedCart = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('guestCart.v1') ?? '[]'));

const fillGuest = async (page: Page, email: string) => {
  await page.getByLabel('Full name').fill('Gina Guest');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Confirm email').fill(email);
  await page.getByLabel('Phone (10 digits)').fill('9876543210');
  await page.getByLabel('Address', { exact: true }).fill('1 Guest Road');
  await page.getByLabel('City').fill('Townsville');
  await page.getByLabel('State').fill('TS');
  await page.getByLabel('Country').fill('India');
  await page.getByLabel('Postal code').fill('123456');
};

test.describe('guest cart', () => {
  test('a visitor fills a cart, checks out as a guest, and gets ONE order with everything in it', async ({ page }) => {
    const a = await seedProduct({ price: 30, stock: 10 });
    const b = await seedProduct({ price: 20, stock: 10 });
    await addToCart(page, a.productid);
    await addToCart(page, b.productid);
    await addToCart(page, a.productid); // same product again: quantity 2, not a second line

    await page.goto('/about');
    const drawer = await openCart(page);
    await expect(drawer.getByText(a.title)).toBeVisible();
    await expect(drawer.getByText(b.title)).toBeVisible();
    await drawer.getByRole('link', { name: 'Checkout as guest' }).click();

    await expect(page).toHaveURL(/\/guest-cart-checkout/);
    await expect(page.getByRole('complementary', { name: 'Your cart' })).toContainText('3 items');
    await expect(page.getByRole('complementary', { name: 'Your cart' })).toContainText('$80.00'); // 30*2 + 20
    const email = `guest${Date.now()}@example.com`;
    await fillGuest(page, email);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(page).toHaveURL(/\/cart-checkout/);
    expect(await savedCart(page)).toEqual([]); // moved to the server; the local copy is gone

    await page.getByLabel('Payment on delivery').check();
    await expect(page.locator('dl', { hasText: 'Total' }).last()).toContainText('$100.00'); // 80 + 5 + 15
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/\/cart-confirmation/);

    const orders = (await db.query(`SELECT orderid, totalamount, contact_email FROM orders WHERE contact_email = $1`, [email])).rows;
    expect(orders).toHaveLength(1);
    expect(Number(orders[0].totalamount)).toBe(100);
    const items = (await db.query(`SELECT productid, quantity FROM orderitems WHERE orderid = $1 ORDER BY productid`, [orders[0].orderid])).rows;
    expect(items).toEqual([{ productid: a.productid, quantity: 2 }, { productid: b.productid, quantity: 1 }].sort((x, y) => x.productid - y.productid));
    expect((await db.query(`SELECT stock FROM products WHERE productid = $1`, [a.productid])).rows[0].stock).toBe(8);
  });

  test('the cart survives a reload and a new tab', async ({ page, context }) => {
    const p = await seedProduct();
    await addToCart(page, p.productid);
    await page.goto('/about');
    await expect((await openCart(page)).getByText(p.title)).toBeVisible();

    const second = await context.newPage();
    await second.goto('/contact');
    await expect((await openCart(second)).getByText(p.title)).toBeVisible();
  });

  test('signing in folds the visitor cart into the account cart (and empties the local copy)', async ({ page }) => {
    const user = await seedUser('customer');
    const mine = await seedProduct({ price: 15 });
    const already = await seedProduct({ price: 25 });
    await db.query(`INSERT INTO cartitems (userid, productid, quantity, sizeid, colorid) VALUES ($1,$2,1,$3,$4)`, [user.userid, already.productid, already.sizeid, already.colorid]);

    await addToCart(page, mine.productid);
    expect(await savedCart(page)).toHaveLength(1);

    await page.goto('/sign-in');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: /sign in|log in/i }).first().click();
    await expect.poll(async () => (await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1`, [user.userid])).rows[0].n, { timeout: 15_000 }).toBe(2);
    await expect.poll(async () => (await savedCart(page)).length).toBe(0);

    await page.goto('/about');
    const drawer = await openCart(page);
    await expect(drawer.getByText(mine.title)).toBeVisible();
    await expect(drawer.getByText(already.title)).toBeVisible();
  });

  test('an empty cart says so instead of showing a form that cannot work', async ({ page }) => {
    await page.goto('/guest-cart-checkout');
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
  });

  test('corrupt or tampered saved carts are ignored rather than breaking the site', async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => localStorage.setItem('guestCart.v1', JSON.stringify([{ productID: 'x', quantity: -5 }, { nope: true }, null, 'junk'])));
    await page.reload();
    // Nothing in it was a real line, so the cart is simply empty (and offers no checkout).
    const cart = await openCart(page);
    await expect(cart.getByText('Your cart is empty')).toBeVisible();
    await expect(cart.getByRole('link', { name: 'Checkout as guest' })).toHaveCount(0);
    await page.evaluate(() => localStorage.setItem('guestCart.v1', '{not json'));
    await page.goto('/guest-cart-checkout');
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
  });

  test('a signed-in customer adding to the cart saves it to the account exactly once', async ({ page, context }) => {
    const user = await seedUser('customer');
    const p = await seedProduct({ price: 18 });
    await loginAs(context, user);
    await addToCart(page, p.productid);
    await addToCart(page, p.productid); // same variant again: quantity 2
    await expect.poll(async () => (await db.query(`SELECT quantity FROM cartitems WHERE userid = $1 AND productid = $2`, [user.userid, p.productid])).rows.map(r => r.quantity)).toEqual([2]);
    expect(await savedCart(page)).toEqual([]); // signed-in carts live on the server, not in localStorage
    await page.goto('/about');
    await expect((await openCart(page)).getByText(p.title)).toHaveCount(1);
  });
});
