import { expect, type Page } from '@playwright/test';

export async function checkFocusSession(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto('/dev/quran/read');
  await page.getByRole('link', { name: 'Start focus session' }).click();
  await expect(page.getByRole('heading', { name: 'Set a reading goal' })).toBeVisible();
  await expect(page.getByLabel('Ayah goal', { exact: true })).toHaveValue('10');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Start reading' }).click();
  const firstAyah = page.getByRole('region', { name: 'Al-Ikhlas, ayah 1' });
  await expect(firstAyah).toBeVisible();

  const readingBox = await firstAyah.locator('[lang="ar"]').boundingBox();
  expect(readingBox).not.toBeNull();
  const { x, y, width, height } = readingBox!;
  await page.mouse.move(x + width * .8, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * .2, y + height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('region', { name: 'Al-Ikhlas, ayah 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Next ayah' }).click();
  await expect(page.getByRole('region', { name: 'Al-Ikhlas, ayah 3' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Al-Ikhlas, ayah 3' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous ayah' }).click();
  await page.getByRole('button', { name: 'Next ayah' }).click();
  await expect(page.getByText('2/10 ayat · 20%')).toBeVisible();

  await page.getByRole('button', { name: 'Write a note' }).click();
  await page.getByLabel('Qur’an journal note', { exact: true }).fill('A synthetic private reflection.');
  await page.getByRole('button', { name: 'Save private note' }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close note' }).click();
  await page.getByRole('button', { name: 'Add to revision bank' }).click();
  await expect(page.getByText('Added to your revision bank.')).toBeVisible();
  expect(await fits()).toBe(true);

  for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Next ayah' }).click();
  await expect(page.getByRole('heading', { name: 'Goal reached' })).toBeVisible();
  await expect(page.getByText('Page 1 of 604')).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: /^10$/ })).toBeVisible();
  await page.getByText('Qur’an journal', { exact: true }).click();
  await expect(page.getByText('A synthetic private reflection.')).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
}

export async function checkFocusTimer(page: Page) {
  await page.clock.install({ time: new Date('2026-12-05T12:00:00Z') });
  await page.goto('/dev/quran-focus');
  await page.getByLabel('Goal type', { exact: true }).selectOption('minutes');
  await page.getByLabel('Minutes', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByRole('region', { name: 'Al-Ikhlas, ayah 1' })).toBeVisible();
  // Fast-forward fires each interval at most once, like a throttled background tab.
  await page.clock.fastForward(65_000);
  await expect(page.getByRole('heading', { name: 'Goal reached' })).toBeVisible();
  await expect(page.getByText(/^1:0[5-9]$/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Goal type', { exact: true })).toHaveValue('minutes');
  await expect(page.getByLabel('Minutes', { exact: true })).toHaveValue('1');
}
