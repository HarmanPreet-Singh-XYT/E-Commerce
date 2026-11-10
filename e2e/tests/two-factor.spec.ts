import { createHmac } from 'crypto';
import { expect, test } from '@playwright/test';
import { api, cleanup, loginAs, seedUser } from './support';

test.afterAll(async () => { await cleanup(); });

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (s: string) => { let bits = 0, v = 0; const out: number[] = []; for (const c of s.replace(/\s/g, '')) { v = (v << 5) | ALPHABET.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
/** A current authenticator code, `offset` 30-second steps from now. */
const totp = (secret: string, offset = 0) => {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = createHmac('sha1', b32(secret)).update(counter).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
};

test.describe('two-step sign-in', () => {
  test('turned on from account settings, then asked for at sign-in', async ({ page, context }) => {
    const u = await seedUser('customer');
    await loginAs(context, u);
    await page.goto('/account-settings');
    const card = page.getByRole('region', { name: 'Two-step sign-in' });
    await card.getByRole('button', { name: 'Turn on' }).click();
    await card.getByLabel('Confirm your password').fill('Passw0rd!Pass');
    await card.getByRole('button', { name: 'Continue' }).click();
    await expect(card.getByAltText('QR code for your authenticator app')).toBeVisible();
    const secret = (await card.locator('code').innerText()).replace(/\s/g, '');
    await card.getByLabel(/Enter the 6-digit code/).fill(totp(secret));
    await card.getByRole('button', { name: 'Turn on' }).click();
    await expect(card.getByText(/Save these recovery codes/)).toBeVisible();
    await expect(card.locator('li')).toHaveCount(10);
    await card.getByRole('button', { name: 'I have saved them' }).click();
    await expect(card.getByText(/On\. Signing in asks for a code/)).toBeVisible();

    // A new browser: the password alone no longer signs in.
    await context.clearCookies();
    await page.goto('/sign-in');
    await page.locator('input[name=email]').fill(u.email);
    await page.locator('input[name=password]').fill('Passw0rd!Pass');
    await page.locator('form button[type=submit]').click();
    const code = page.getByLabel('Authenticator code');
    await expect(code).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);

    await code.fill('000000');
    await page.locator('form button[type=submit]').click();
    await expect(page.getByText('That code is not right')).toBeVisible();

    await code.fill(totp(secret, 1)); // the step after the one used to turn it on
    await page.locator('form button[type=submit]').click();
    await expect(page).not.toHaveURL(/\/sign-in/);
    expect((await api('/api/user/2fa', undefined, { token: (await context.cookies()).find(c => c.name === 'sessionhold')?.value })).data.enabled).toBe(true);
  });
});
