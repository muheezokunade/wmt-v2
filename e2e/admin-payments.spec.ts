import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Right after a member opens, a click can come too soon to open a section (a person is never that quick; at 390 the
// press and release land but no click follows). Try again until it opens, closing nothing that already had.
const openSection = async (page: Page, summary: string, inside: ReturnType<Page['getByRole']>) => {
  await expect(async () => {
    if (!(await inside.isVisible())) await page.getByText(summary).click();
    await expect(inside).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
};

test('admin payments fit and an early-exit fee can be recorded', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/admin-payments');
  await page.getByLabel('Find a member', { exact: true }).fill('Yus');
  await page.getByRole('button', { name: /Yusuf.*Past due/i }).click();
  await expect(page.getByRole('heading', { name: 'Early-exit charges' })).toBeVisible();
  await openSection(page, 'Record fee collected', page.getByRole('textbox', { name: 'Payment reference' }));
  await page.getByRole('textbox', { name: 'Payment reference' }).fill('fixture-exit');
  await page.getByRole('button', { name: 'Record collected fee' }).click();
  await expect(page.getByText('Collected · 18 Dec 2026')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('A-03: payment lists, filters and reference search fit, and a row opens the member in view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/admin-payments');
  await page.getByRole('radio', { name: 'Payments' }).click();
  for (const [name, count] of [['All payments 7', 7], ['Possible duplicates 1', 1], ['Refunds 1', 1], ['Disputes 1', 1], ['Pending or failed 2', 2]] as const) {
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('region', { name: 'Payments', exact: true }).getByRole('button')).toHaveCount(count);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'All payments 7' }).click();
  await page.getByLabel('Find a member', { exact: true }).fill('fixture-second');
  await page.getByRole('button', { name: /Halimah.*Possible duplicate/ }).click();
  await expect(page.getByRole('heading', { name: 'Halimah', exact: true })).toBeInViewport();
  await expect(page.getByText('Possible duplicate payment.')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

// REFUND-UI (second audit): the Worker refunds test payments only. With live keys the page gives Paystack's steps instead.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`REFUND-UI: live payments show the steps in Paystack, not a button that fails, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/admin-payments?live');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByLabel('Find a member', { exact: true }).fill('Hal');
    await page.getByRole('button', { name: /^Halimah/ }).click();
    await expect(page.getByText('Refund payment')).toHaveCount(0);
    await page.getByText('How to refund this in Paystack').first().click();
    const steps = page.getByRole('list', { name: 'Refund steps' }).first();
    await expect(steps.getByRole('listitem')).toHaveCount(5);
    await expect(steps.getByRole('link', { name: 'Paystack' })).toHaveAttribute('href', 'https://dashboard.paystack.com/#/transactions');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `refund-steps-${look}`, 'Payments');
  });
}

// UX-ADMIN (M-61, M-62, N-116): what's waiting comes first; on a phone or tablet the member is a page of their own.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`UX-ADMIN: what needs sorting out leads to the member and back, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/admin-payments');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('region', { name: 'To sort out' }).getByRole('listitem')).toHaveCount(4);
    await expect(page.getByText('2 need attention')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Members' }).getByRole('button').first()).toContainText('Safiyyah');
    await checkScreen(page, testInfo, seen, `payments-${look}`, 'Payments');

    // PAYMENTS-ACTIVE: Abdullah has left, so he is under the closed "Inactive" row.
    await page.getByRole('button', { name: /^Inactive/ }).click();
    const row = page.getByRole('button', { name: /^Abdullah/ });
    await row.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await row.click();
    await expect(page.getByRole('heading', { name: 'Abdullah', exact: true })).toBeInViewport();
    expect(page.url()).not.toContain('abdullah');
    const small = (page.viewportSize()?.width ?? 0) < 1024;
    await expect(page.getByRole('region', { name: 'Members' })).toBeVisible({ visible: !small });
    if (small) {
      await page.getByRole('button', { name: 'Back to the list' }).click();
      await expect(row).toBeInViewport();
      expect(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThan(5);
    }
    await page.getByRole('button', { name: 'Open Halimah' }).click();
    await expect(page.getByText('Possible duplicate payment.')).toBeVisible();
    await checkScreen(page, testInfo, seen, `payments-member-${look}`, 'Payments');
  });
}
