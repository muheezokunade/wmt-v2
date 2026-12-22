import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    // The previews stand alone, without the app's own <main>.
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// G-05, made-up data and no sign-in: every state at 390, 820 and 1440, in Plain, Dawn and Dusk.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`G-05: coin shop screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string) => {
      await checkScreen(page, testInfo, seen, `coin-shop-${name}-${look}`, 'Coin shop');
      await noAxeFailures(page, name);
    };
    await page.goto('/dev/you/shop');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('button', { name: 'Sample tote bag: 80 coins to go' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sample prayer mat: Needs the Green belt' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sample tee: Sold out' })).toBeDisabled();
    await check('member');
    await page.getByRole('button', { name: 'Redeem Sample bottle' }).click();
    const sheet = page.getByRole('dialog', { name: 'Sample bottle' });
    await sheet.getByText('Ivory').click();
    await sheet.getByLabel('How can we get it to you?').fill('5 Sample Street, Ikeja');
    await expect(sheet.getByRole('button', { name: 'Redeem for 1,000 coins' })).toBeEnabled();
    await check('sheet');
    await page.goto('/dev/you/shop?month&long');
    await expect(page.getByText(/You’ve redeemed this month/)).toBeVisible();
    await check('used');
    await page.goto('/dev/you/shop?empty&overdue');
    await expect(page.getByText(/No rewards yet/)).toBeVisible();
    await check('empty');
    await page.goto('/dev/you/shop-admin');
    await expect(page.getByText('This is your own request. Another admin has to answer it.')).toBeVisible();
    await page.getByRole('button', { name: 'Decline' }).first().click();
    await page.getByRole('button', { name: 'Decline and give back 1,000 coins' }).click();
    await expect(page.getByText('Say why, so Halimah knows.')).toBeVisible();
    await check('admin-decline');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /^Sample bottle/ }).click();
    await expect(page.getByRole('heading', { name: 'Change this reward' })).toBeInViewport();
    await expect(page.getByRole('form', { name: 'Change Sample bottle' })).toBeVisible();
    await check('admin');
  });
}

test('G-05: closed, the shop offers nothing, and You’s Coins row opens the balance (SHOW-REWARDS)', async ({ page }) => {
  await page.goto('/dev/you/shop?closed');
  await expect(page.getByText(/isn’t open yet/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How you earn coins' })).toBeVisible();
  await page.goto('/dev/you');
  await expect(page.getByRole('link', { name: /^Coins Your balance, what you earned and spent/ })).toHaveAttribute('href', '/you/shop');
  await expect(page.getByText('Coin shop')).toHaveCount(0);
});

// Signed in, against the database (e2e/setup-shop.sql): her coins leave when she asks, and come back when she cancels.
test('G-05: redeem a reward, then cancel it', async ({ page }, testInfo) => {
  test.skip(!hasMember() || !process.env.COIN_SHOP, 'needs the local test member and shop (e2e/setup-shop.sql)');
  test.skip(testInfo.project.name !== '390', 'runs once: one reward a month');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/you');
  await page.getByRole('link', { name: /Coin shop/ }).click();
  const balance = page.getByRole('region', { name: 'Your coins' });
  const coins = async () => Number(/[\d,]+/.exec((await balance.locator('p').nth(1).textContent()) ?? '')?.[0].replace(/,/g, ''));
  await expect(page.getByRole('button', { name: /^Sample prize: [\d,]+ coins to go$/ })).toBeDisabled();
  const before = await coins();
  expect(before).toBeGreaterThanOrEqual(1000);
  await page.getByRole('button', { name: 'Redeem Sample bottle' }).click();
  const sheet = page.getByRole('dialog', { name: 'Sample bottle' });
  await sheet.getByText('Ivory').click();
  await sheet.getByLabel('How can we get it to you?').fill('Synthetic address');
  await sheet.getByRole('button', { name: 'Redeem for 1,000 coins' }).click();
  await expect(page.getByText(/Asked for: Sample bottle/)).toBeVisible();
  await expect(page.getByText(/You’ve redeemed this month/)).toBeVisible();
  expect(await coins()).toBeLessThan(before);
  await expect(page.getByText('2 left')).toBeVisible();
  await checkScreen(page, testInfo, seen, 'coin-shop-asked', 'Coin shop');
  await page.getByRole('button', { name: 'Cancel Sample bottle' }).click();
  await expect(page.getByText('Cancelled. Your 1,000 coins are back.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Redeem Sample bottle' })).toBeEnabled();
  await expect(page.getByText('3 left')).toBeVisible();
});
