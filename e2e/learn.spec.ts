import { expect, test } from '@playwright/test';

test('Learn preview opens the course and shows its next lesson without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto('/dev/learn');
  await expect(page.getByRole('progressbar', { name: 'Course progress' })).toHaveAttribute('aria-valuenow', '44');
  expect(await fits()).toBe(true);
  await page.getByRole('link', { name: 'Continue lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Python for data analysis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue: Lesson 2 · Grouping data' })).toBeVisible();
  await expect(page.locator('#lesson-group')).toBeFocused();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});

test('UX-GROW: a course is added in three steps, with nothing wider than the phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const fits = () => page.locator('form').evaluate((form) => [...form.querySelectorAll('*')].every((el) => el.getBoundingClientRect().right <= innerWidth));
  await page.goto('/dev/learn');
  await page.getByRole('link', { name: 'Add a course' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Give the course a name.')).toBeVisible();
  await expect(page.getByLabel('Course name')).toBeFocused();
  await page.getByLabel('Course name').fill('Arabic for beginners');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'When will you study?' })).toBeFocused();
  await page.getByRole('button', { name: 'Tue' }).click();
  await expect(page.getByText('Study days · 1 a week')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('First lesson', { exact: true }).fill('The alphabet');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Save course' }).click();
  await expect(page).toHaveURL(/\/dev\/learn\/python$/);
});
