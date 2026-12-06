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
  // UI audit finding 13: each field's help is a 44px info button that opens a sheet.
  const help = page.getByRole('button', { name: /^About / });
  await expect(help).toHaveCount(3);
  for (const item of await help.all()) await expect(item).toHaveCSS('color', 'rgb(255, 255, 255)');
  await help.first().click();
  await expect(page.getByRole('dialog').getByText('The name you want us to use.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('First name', { exact: true }).fill('Aisha');
  await page.getByLabel('WhatsApp number', { exact: true }).fill('0801 234 5678');
  await page.getByLabel('Email', { exact: true }).fill('aisha@example.test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(help).toHaveCount(1);
  await expect(help).toHaveCSS('color', 'rgb(255, 255, 255)');
  await help.click();
  await expect(page.getByRole('dialog').getByText('These choices tell us what you want to focus on when you join.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Got it' }).click();
  await page.getByLabel('Study', { exact: true }).check();
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your place is saved' }),
  ).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});

test('a first-time visitor starts the offline cache when leaving the homepage', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'WMT 2027', exact: true })).toBeVisible();
  const registered = () => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration('/')));
  expect(await registered()).toBe(false);
  const secondScene = page.getByRole('region', { name: 'Every day counts' });
  await expect(secondScene.locator('img')).toHaveCount(0);
  await secondScene.scrollIntoViewIfNeeded();
  await expect.poll(() => secondScene.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  await expect.poll(registered).toBe(true);
});
