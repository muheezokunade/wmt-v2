import { expect, test } from '@playwright/test';

test('public website pages and season sign-up fit without console errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const fits = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  for (const [path, heading] of [
    ['/', 'WMT 2027'],
    ['/about', 'About We Move Tomorrow'],
    ['/how-it-works', 'How it works'],
    ['/rules', 'Our rules'],
  ]) {
    await page.goto(path!);
    await expect(
      page.getByRole('heading', { level: 1, name: heading, exact: true }),
    ).toBeVisible();
    expect(await fits()).toBe(true);
  }
  await page.goto('/dev/join/2027');
  await expect(
    page.getByRole('heading', { name: 'Save your place' }),
  ).toBeVisible();
  await page.getByLabel('First name').fill('Aisha');
  await page.getByLabel('WhatsApp number').fill('0801 234 5678');
  await page.getByLabel('Email').fill('aisha@example.test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Study', { exact: true }).check();
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your place is saved' }),
  ).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});
