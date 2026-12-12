import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-18: Close your day with share targets and past entries (sample data, no sign-in).
test('Close your day: share with family, buddy or mentor; past entries by month', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/today/close');
  await expect(page.getByRole('switch', { name: /My buddy/ })).toBeVisible();
  await expect(page.getByRole('switch', { name: /My mentor/ })).toBeVisible();
  await page.getByText('Past entries', { exact: true }).click(); // finding 30: behind a row
  await expect(page.getByRole('heading', { name: 'Your past entries' })).toBeVisible();
  await expect(page.getByText('3 days of gratitude in a row')).toBeVisible();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next month' }).click();
  await checkScreen(page, testInfo, seen, 'close-your-day-history', 'Close your day');
});
