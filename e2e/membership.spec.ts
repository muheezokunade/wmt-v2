import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// PAY-02: the Membership screen with sample data (no sign-in, no payment is started).
test('Membership: the price and Pay when not paid; the card and payments when active', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/you/membership');
  await expect(page.getByText('MEMBERSHIP · NOT STARTED YET')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay ₦5,000' })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'membership', 'Membership');

  await page.goto('/dev/you/membership?paid');
  await expect(page.getByText('MEMBERSHIP · ACTIVE')).toBeVisible();
  await expect(page.getByText(/^Visa ending 4081\./)).toBeVisible();
  await expect(page.getByRole('button', { name: /Pay/ })).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'membership-paid', 'Membership');
});
