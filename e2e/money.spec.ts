import { expect, test } from '@playwright/test';

test('Money opens on the populated month and calculates zakat with a displayed source', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.goto('/dev/money');
  await expect(page.getByRole('combobox', { name: 'Month' })).toHaveValue('2026-11-01');
  await expect(page.getByText('₦184,500')).toBeVisible();
  expect(await fits()).toBe(true);

  await page.getByRole('link', { name: 'Add a transaction' }).click();
  await page.getByRole('radio', { name: 'Saved' }).check();
  await expect(page.getByRole('radio', { name: 'Emergency fund' })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('link', { name: /Zakat check/ }).click();
  await page.getByRole('textbox', { name: 'How much have you saved?', exact: true }).fill('100000');
  await page.getByRole('textbox', { name: 'Today’s price for 1 gram of silver', exact: true }).fill('100');
  await page.getByRole('radio', { name: 'Yes' }).check();
  await page.getByRole('button', { name: 'Check zakat' }).click();
  await expect(page.getByRole('heading', { name: /₦2,500/ })).toBeVisible();
  await expect(page.getByText(/612\.36 g of silver at ₦100 a gram/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'National Zakat Foundation' })).toBeVisible();
  expect(await fits()).toBe(true);
  for (const [label, heading] of [[/^Monthly plan/, 'Monthly plan'], [/^Savings goals/, 'Savings goals']] as const) {
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByLabel('Money tools', { exact: true }).getByRole('link', { name: label }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(await fits()).toBe(true);
  }
  expect(errors).toEqual([]);
});

// UX Auditor M-18: "₦12,500,000" broke as "₦12,500,00" and "0".
for (const width of [320, 390]) {
  test(`M-18: amounts in the millions stay on one line at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/dev/money');
    await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-09-01');
    for (const amount of ['₦12,350,000', '₦25,000,000', '₦12,500,000']) {
      const text = page.getByText(amount, { exact: true });
      await expect(text).toBeVisible();
      expect(await text.evaluate((el) => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size; }), amount).toBe(1);
      const box = (await text.boundingBox())!;
      expect(box.x, amount).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, amount).toBeLessThanOrEqual(width);
    }
  });
}

test('UX-GROW: Money fits a phone set to 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/dev/money', '/dev/money/plan', '/dev/money/goals', '/dev/money/zakat', '/dev/money/new']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    // The tab bar has its own fix (UX-SYSTEM).
    expect(await page.evaluate(() => [...document.querySelectorAll('#root *')]
      .filter((el) => !el.closest('nav') && el.checkVisibility() && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.textContent)), path).toEqual([]);
  }
});
