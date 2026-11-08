import { createHmac } from 'crypto';
import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { adminApi, api, cleanup, db, deliver, loginAs, placeCodOrder, seedProduct, seedUser, type TestUser } from './support';

const alert = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');
let admin: TestUser;
test.beforeAll(async () => { admin = await seedUser('admin', false); });
test.afterAll(async () => {
  await db.query(`DELETE FROM articles WHERE title LIKE 'E2E Article%'`);
  await db.query(`DELETE FROM categories WHERE name LIKE 'E2E Many%'`).catch(() => {});
  await db.query(`DELETE FROM contact_queries WHERE name LIKE 'E2E Contact%'`);
  await db.query(`DELETE FROM shipping_rates`);
  await cleanup();
});

test.describe('addresses and the way back to checkout', () => {
  test('a US customer adds an address, is led back to checkout, and orders', async ({ page, context }) => {
    const user = await seedUser('customer', false);
    const product = await seedProduct({ price: 30 });
    await loginAs(context, user);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await expect(page.getByRole('heading', { name: 'Address Required' })).toBeVisible();
    await page.getByRole('button', { name: 'Go to Account Settings' }).click();
    await expect(page).toHaveURL(/account-settings\?next=%2Fcheckout%2F/);
    await expect(page.getByText('Add a delivery address, then come back to finish your order.')).toBeVisible();

    await page.locator('#address').click();
    await page.getByRole('button', { name: /add address/i }).first().click();
    await page.locator('[role=dialog] #home').check({ force: true });
    for (const [id, v] of Object.entries({ name: 'Al', contactnumber: '+1 415 555 0123', addressline1: '1600 Amphitheatre Parkway', city: 'Mountain View', state: 'California', country: 'United States', postalcode: '94043' })) {
      await page.locator(`[role=dialog] #${id}`).fill(v); // line 2 deliberately left blank
    }
    await page.locator('[role=dialog] button[type=submit]').click();
    await expect(page.getByRole('link', { name: /Continue to checkout/ })).toBeVisible();
    const saved = (await db.query(`SELECT postalcode, state, addressline2 FROM addresses WHERE userid = $1`, [user.userid])).rows;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ postalcode: '94043', state: 'California' });
    expect(saved[0].addressline2 ?? '').toBe('');

    await page.getByRole('link', { name: /Continue to checkout/ }).click();
    await expect(page).toHaveURL(/\/checkout\//);
    await page.getByLabel('Payment on delivery').check();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/order-confirmation/);
  });

  test('the ?next= parameter can never send people off-site', async ({ page, context }) => {
    const user = await seedUser('customer');
    await loginAs(context, user);
    await page.goto('/account-settings?next=https://evil.example/x');
    await expect(page.getByRole('link', { name: /Continue to checkout/ })).toHaveCount(0);
    await page.goto('/account-settings?next=//evil.example');
    await expect(page.getByRole('link', { name: /Continue to checkout/ })).toHaveCount(0);
  });

  test('a rejected address stays open and says why', async ({ page, context }) => {
    const user = await seedUser('customer', false);
    await loginAs(context, user);
    await page.goto('/account-settings');
    await page.locator('#address').click();
    await page.getByRole('button', { name: /add address/i }).first().click();
    await page.locator('[role=dialog] #home').check({ force: true });
    for (const [id, v] of Object.entries({ name: 'Audit Person', contactnumber: '4155550123', addressline1: '1 Main St', city: 'Town', state: 'CA', country: 'United States', postalcode: '94043' })) await page.locator(`[role=dialog] #${id}`).fill(v);
    // Take the browser's own checks out of the way to prove the server's message reaches the screen.
    await page.locator('[role=dialog] form').evaluate(f => f.setAttribute('novalidate', ''));
    await page.locator('[role=dialog] #postalcode').fill('!!');
    await page.locator('[role=dialog] button[type=submit]').click();
    await expect(page.locator('[role=dialog]').getByRole('alert')).toContainText(/postal code/i);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM addresses WHERE userid = $1`, [user.userid])).rows[0].n).toBe(0);
  });

  test('checkout lets the customer pick the delivery address, and shipping follows it', async ({ page, context }) => {
    await adminApi(admin, '/shipping-rates', { country: 'India', rate: 2 });
    await adminApi(admin, '/shipping-rates', { country: 'Canada', rate: 9 });
    const user = await seedUser('customer'); // default address is in India
    await db.query(`INSERT INTO addresses (userid, addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, is_default)
                    VALUES ($1,'WORK','Second Place','9876543210','2 Maple Road','', 'Toronto','ON','Canada','M5V 2T6',false)`, [user.userid]);
    const product = await seedProduct({ price: 40 });
    await loginAs(context, user);
    await page.goto(`/checkout/${product.productid}/${product.sizeid}/${product.colorid}`);
    await page.getByLabel('Payment on delivery').check();
    await expect(page.locator('dl', { hasText: 'Shipping Charge' })).toContainText('$2.00');
    await page.getByLabel('Deliver to').selectOption({ label: /Second Place/ as any }).catch(async () => {
      const value = await page.getByLabel('Deliver to').locator('option', { hasText: 'Second Place' }).getAttribute('value');
      await page.getByLabel('Deliver to').selectOption(value!);
    });
    await expect(page.locator('dl', { hasText: 'Shipping Charge' })).toContainText('$9.00');
    expect((await db.query(`SELECT country FROM addresses WHERE userid = $1 AND is_default`, [user.userid])).rows[0].country).toBe('Canada');
    await page.getByLabel('Payment on delivery').check();
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page).toHaveURL(/order-confirmation/);
    const orderid = Number(page.url().split('/').pop());
    expect(Number((await db.query(`SELECT shippingcost FROM shipping WHERE orderid = $1`, [orderid])).rows[0].shippingcost)).toBe(9);
  });
});

test.describe('new accounts and email confirmation', () => {
  test('sign-up leads to a clear "confirm your email" page, and a banner follows until it is done', async ({ page }) => {
    const email = `e2e${Date.now()}new@example.com`;
    await page.goto('/sign-up');
    await page.locator('input[name=name]').fill('Li');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill('Passw0rd!Pass');
    await page.locator('input[name=repassword]').fill('Passw0rd!Pass');
    await page.locator('input[name=mobilenum]').fill(`+44 79${String(Date.now()).slice(-8)}`);
    await page.locator('input[name=dob]').fill('1990-05-05');
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /sign up|create/i }).first().click();
    await expect(page).toHaveURL(/\/welcome\?email=/);
    await expect(page.getByRole('heading', { name: /Welcome to/ })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await page.getByRole('button', { name: 'Send the link again' }).click();
    await expect(page.getByRole('status')).toContainText('on its way');

    // A brand-new account can't sign in until the email is confirmed.
    await db.query(`UPDATE users SET signup_unconfirmed = false WHERE email = $1`, [email]);
    await page.getByRole('link', { name: 'Go to sign in' }).click();
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: /sign in to your account/i }).click();
    await expect(page.getByText('Please confirm your email address to place orders.')).toBeVisible();
    await db.query(`UPDATE users SET email_verified_at = now() WHERE email = $1`, [email]);
    await page.reload();
    await expect(page.getByText('Please confirm your email address to place orders.')).toHaveCount(0);
  });

  test('an unconfirmed sign-up cannot sign in and gets the same message as a wrong password', async ({ page }) => {
    const email = `e2e${Date.now()}unc@example.com`;
    await db.query(`DELETE FROM users WHERE email = $1`, [email]);
    await page.goto('/sign-up');
    await page.locator('input[name=name]').fill('Una Confirmed');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill('Passw0rd!Pass');
    await page.locator('input[name=repassword]').fill('Passw0rd!Pass');
    await page.locator('input[name=mobilenum]').fill(`+44 78${String(Date.now()).slice(-8)}`);
    await page.locator('input[name=dob]').fill('1990-05-05');
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /sign up|create/i }).first().click();
    await expect(page).toHaveURL(/\/welcome\?email=/);
    await page.goto('/sign-in');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill('Passw0rd!Pass');
    await page.getByRole('button', { name: /sign in to your account/i }).click();
    await expect(page.getByText('Your Email address or Password is Incorrect')).toBeVisible();
  });
});

test.describe('out of stock', () => {
  test('a sold-out product says so and cannot be added or bought; low stock warns', async ({ page }) => {
    const sold = await seedProduct({ stock: 0 });
    await page.goto(`/product/${sold.productid}`);
    await expect(page.getByText('Out of stock')).toBeVisible();
    await expect(page.getByRole('button', { name: 'SOLD OUT' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'BUY NOW' })).toBeDisabled();
    await expect(page.getByText('In stock')).toHaveCount(0);

    const low = await seedProduct({ stock: 3 });
    await page.goto(`/product/${low.productid}`);
    await expect(page.getByText('Only 3 left')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ADD TO CART' })).toBeEnabled();
  });
});

test.describe('wishlist', () => {
  test('a visitor who is not signed in is told to sign in, not ignored', async ({ page }) => {
    const p = await seedProduct();
    await page.goto(`/product/${p.productid}`);
    await page.getByRole('button', { name: /add to wishlist/i }).click();
    await expect(page.getByText('Sign in to save favourites.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' }).last()).toHaveAttribute('href', '/sign-in');
  });

  test('saved items move to the cart in one click, or send you to choose options', async ({ page, context }) => {
    const user = await seedUser('customer');
    const simple = await seedProduct({ price: 12 });
    const choosy = await seedProduct({ price: 14 });
    await db.query(`INSERT INTO productsizes (productid, sizename, instock) VALUES ($1,'XL',true)`, [choosy.productid]);
    await db.query(`INSERT INTO wishlistitems (userid, productid) VALUES ($1,$2),($1,$3)`, [user.userid, simple.productid, choosy.productid]);
    await loginAs(context, user);
    await page.goto('/account-settings');
    await page.locator('#wishlist').click();
    const row = (title: string) => page.getByRole('listitem').filter({ hasText: title });

    await row(simple.title).getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByText('Moved to your cart.')).toBeVisible();
    await expect(row(simple.title)).toHaveCount(0);
    expect((await db.query(`SELECT quantity FROM cartitems WHERE userid = $1 AND productid = $2`, [user.userid, simple.productid])).rows).toEqual([{ quantity: 1 }]);
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM wishlistitems WHERE userid = $1 AND productid = $2`, [user.userid, simple.productid])).rows[0].n).toBe(0);

    await row(choosy.title).getByRole('button', { name: 'Add to cart' }).click();
    await expect(page).toHaveURL(new RegExp(`/product/${choosy.productid}$`));
    expect((await db.query(`SELECT COUNT(*)::int AS n FROM cartitems WHERE userid = $1 AND productid = $2`, [user.userid, choosy.productid])).rows[0].n).toBe(0);
  });
});

test.describe('contact and email preferences', () => {
  test('a message is acknowledged on screen and lands in the admin inbox', async ({ page, context }) => {
    await page.goto('/contact');
    await expect(page.locator('body')).not.toContainText('Beaver Dams');
    await expect(page.locator('body')).not.toContainText('(607) 936-8058');
    await expect(page.locator('body')).not.toContainText('[Your E-commerce Site Name]');
    await page.getByLabel('Your name').fill('E2E Contact Person');
    await page.getByLabel('Your email').fill('contact@example.com');
    await page.getByLabel('Your phone number').fill('+1 415 555 0123');
    await page.getByLabel('Your message').fill('Where is my parcel? Order 1234.');
    await page.getByRole('button', { name: /send|submit/i }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Thank you!' })).toContainText('reference #');
    await expect(page.getByLabel('Your message')).toHaveValue('');

    await loginAs(context, admin);
    await page.goto('/admin/messages');
    const card = page.locator('section').filter({ hasText: 'E2E Contact Person' });
    await expect(card).toContainText('Where is my parcel? Order 1234.');
    await card.getByRole('button', { name: 'Mark handled' }).click();
    await expect(page.getByRole('status')).toContainText('Marked handled');
    await expect(page.locator('section').filter({ hasText: 'E2E Contact Person' })).toHaveCount(0);
  });

  test('offers can be switched off in settings, and from the link in an email', async ({ page, context }) => {
    const user = await seedUser('customer');
    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [user.userid]);
    await loginAs(context, user);
    await page.goto('/account-settings');
    const box = page.getByLabel(/Send me offers and reminders/);
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(page.getByRole('status')).toContainText('no longer receive');
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [user.userid])).rows[0].promotional).toBe(false);

    await db.query(`UPDATE users SET promotional = true WHERE userid = $1`, [user.userid]);
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ uid: user.userid, purpose: 'unsubscribe', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}`;
    const token = `${head}.${createHmac('sha256', process.env.E2E_JWT_KEY ?? 'e2e-jwt-key').update(head).digest('base64url')}`;
    const anon = await context.browser()!.newPage({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' });
    await anon.goto(`/unsubscribe?token=${token}`);
    await expect(anon.getByRole('heading', { name: /You.re unsubscribed/ })).toBeVisible();
    expect((await db.query(`SELECT promotional FROM users WHERE userid = $1`, [user.userid])).rows[0].promotional).toBe(false);
    await anon.goto('/unsubscribe?token=tampered');
    await expect(anon.getByRole('heading', { name: /isn.t valid/ })).toBeVisible();
    await anon.close();
  });
});

test.describe('orders and invoices', () => {
  test('"View Invoice" on the orders list downloads the PDF', async ({ page, context }) => {
    const user = await seedUser('customer');
    const orderid = await placeCodOrder(user, await seedProduct());
    await loginAs(context, user);
    await page.goto('/orders');
    await expect(page.getByText(`#${orderid}`, { exact: true })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'View Invoice' }).click()]);
    expect(download.suggestedFilename()).toBe(`INV-${String(orderid).padStart(8, '0')}.pdf`);
    expect(fs.readFileSync(await download.path() as string).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('the order page uses one order number, plain wording, and no hard-coded country code', async ({ page, context }) => {
    const user = await seedUser('customer');
    const orderid = await placeCodOrder(user, await seedProduct());
    await loginAs(context, user);
    await page.goto(`/order-detail/${orderid}`);
    await expect(page.getByText(`#${orderid}`).first()).toBeVisible();
    await expect(page.getByText('Thank you for shopping with us!')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('+91');
    await expect(page.locator('body')).not.toContainText(`IN${orderid}`);
  });
});
