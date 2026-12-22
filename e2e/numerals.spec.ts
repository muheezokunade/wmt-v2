import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

// UX-SYSTEM (UX audit, 22 Dec). M-03: the ₦ had one weight, thick and dark beside thin digits.
// N-06: big numbers used fixed-width digits, so 81% read as "8 1 %".
test('M-03, N-06: the ₦ follows the weight of its digits, and big numbers have no gaps in them', async ({ page }) => {
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  await page.goto('/you/membership');
  await expect(page.getByText(/₦[\d,]+/).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  // A sign with one weight is as wide in thin as in bold. Ours gets wider with the digits beside it.
  const [thin, bold, digits] = await page.getByText(/₦[\d,]+/).first().evaluate((el) => [[300, '₦'], [800, '₦'], [300, '5']].map(([weight, text]) => {
    const span = document.createElement('span');
    span.style.fontWeight = String(weight);
    span.style.fontSize = '100px';
    span.textContent = String(text);
    el.append(span);
    const { width } = span.getBoundingClientRect();
    span.remove();
    return width;
  }));
  expect(bold! - thin!).toBeGreaterThan(1);
  expect(thin!).toBeGreaterThan(digits!);

  await page.goto('/today');
  // In the hero, so it's never the small number on the bell.
  const percent = page.locator('[data-sky-end]').getByText(/^\d+%$/).first();
  await expect(percent).toBeVisible();
  // Two 1s are narrower than two 0s only when each digit has its own width.
  const [ones, zeros] = await percent.evaluate((el) => ['11', '00'].map((digits) => {
    const span = document.createElement('span');
    span.textContent = digits;
    el.append(span);
    const { width } = span.getBoundingClientRect();
    span.remove();
    return width;
  }));
  expect(ones!).toBeLessThan(zeros! * 0.8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
