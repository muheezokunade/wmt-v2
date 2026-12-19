import { expect, test } from '@playwright/test';

test('the five weekly cards fit, share a public summary and retain answers while navigating', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: ({ files, text }: { files: File[]; text: string }) => {
        const file = files[0];
        document.documentElement.dataset.sharedImage = file?.size ? file.type : '';
        document.documentElement.dataset.sharedText = text;
        return Promise.resolve();
      },
    });
  });
  await page.goto('/dev/weekly-story');
  const fits = () => page.locator('section[aria-label="Weekly story"]').evaluate(
    (element) => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth,
  );
  await expect(page.getByText(/your best day was Tuesday/i)).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Your family averaged 82%.')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('I walked with my family after Asr.')).toBeVisible();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Share your card' });
  await expect(sheet.getByRole('img', { name: /^Your card: MY WEEK/ })).toBeVisible();
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-shared-image', 'image/png');
  await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'We Move Tomorrow');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('What worked?', { exact: true }).fill('Made time to walk.');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByLabel('What is one change you’ll make next week?', { exact: true })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: /card 4:/i }).click();
  await expect(page.getByLabel('What worked?', { exact: true })).toHaveValue('Made time to walk.');
  await page.getByRole('link', { name: 'Close weekly story' }).click();
  await expect(page).toHaveURL(/\/dev\/today$/);
  expect(errors).toEqual([]);
});
