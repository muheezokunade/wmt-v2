import { expect, test } from '@playwright/test';

test('Learn preview opens the course and shows its next lesson without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto('/dev/learn');
  await expect(page.getByRole('img', { name: 'Python for data analysis progress: 44%' })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('link', { name: 'Continue lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Python for data analysis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue: Lesson 2 · Grouping data' })).toBeVisible();
  await expect(page.locator('#lesson-group')).toBeFocused();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});
