import { expect, test } from '@playwright/test';

// #830 (24 Dec): the day closes at 23:00 while "Are you sure?" is open, on a row far down the page. "Yes" did nothing and said nothing.
test('Today: the day closed while the question was open, and the page says so where it can be seen', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-24T12:00:00Z') });
  await page.goto('/dev/today?moved&lock=1');
  await page.clock.runFor(1_000);
  const isha = page.getByRole('checkbox', { name: /Isha/ });
  await isha.click();
  const yes = page.getByRole('dialog', { name: 'Are you sure?' }).getByRole('button', { name: 'Yes, Alhamdulillah' });
  await expect(yes).toBeVisible();
  await page.clock.runFor(90_000);
  await yes.click();
  await page.clock.runFor(500);
  await expect(page.getByText("A tick wasn't saved: that day had already locked.")).toBeInViewport({ ratio: 1 });
  await expect(isha).toHaveAttribute('aria-checked', 'false');
});
