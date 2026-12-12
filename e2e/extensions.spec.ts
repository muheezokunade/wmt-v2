import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-20: Ask for more time (a renewal in its grace) and the owner's Extensions screen, with sample data.
test('Extensions: a member asks for more time; the owner decides, an admin only sees', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/you/membership?renewal');
  await page.getByRole('button', { name: 'Ask for more time' }).click();
  await expect(page.getByLabel('Why do you need more time?', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await checkScreen(page, testInfo, seen, 'membership-more-time', 'Membership');

  await page.goto('/dev/you/extensions');
  await expect(page.getByText('Halimah asks for more time')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(2);
  await expect(page.getByText('Last 30 days')).toBeVisible();
  await checkScreen(page, testInfo, seen, 'extensions', 'Extensions');

  await page.goto('/dev/you/extensions?admin');
  await expect(page.getByText('Only the Space owner can decide.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
});
