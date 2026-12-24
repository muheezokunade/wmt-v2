import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// D-06 on staging: the test member books a leave day from Leave and grace, sees it listed, and
// cancels it (credits come back). Runs once: it changes the test member.
test('leave: book a day ahead, then cancel it', async ({ page }, testInfo) => {
  test.skip(!hasMember(), 'needs the staging test member');
  test.skip(testInfo.project.name !== '390', 'runs once: it changes the test member');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/you/grace');
  await expect(page.getByRole('region', { name: 'Leave days' })).toBeVisible();
  // The hero shows 0 until the member's leave has loaded (first run: read too early).
  await page.waitForLoadState('networkidle');

  // A day left over from an interrupted run is cancelled first.
  const leftover = page.getByRole('button', { name: /^Cancel leave on / });
  while (await leftover.count()) {
    await leftover.first().click();
    await expect(page.getByRole('status')).toHaveText('Leave cancelled.');
  }
  await expect.poll(() => leaveLeft(page), { message: 'the test member has a leave day to use' }).toBeGreaterThan(0);
  const before = await leaveLeft(page);

  // Three days from now on the member's clock (Lagos): always this month or next.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(Date.now() + 3 * 86_400_000));
  await page.getByRole('button', { name: 'Take a leave day' }).click();
  await page.getByLabel('Leave day', { exact: true }).selectOption(day);
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Leave booked for');
  await expect(page.getByText(/^Leave booked\. /)).toBeVisible();
  await checkScreen(page, testInfo, seen, 'leave-booked', 'Leave and grace');

  await page.getByRole('button', { name: /^Cancel leave on / }).click();
  await expect(page.getByRole('status')).toHaveText('Leave cancelled.');
  await expect(page.getByText(/^Leave booked\. /)).toHaveCount(0);
  await expect.poll(() => leaveLeft(page)).toBe(before);
});

/** The hero's number: leave days left this month. */
async function leaveLeft(page: import('@playwright/test').Page): Promise<number> {
  const text = await page.getByRole('region', { name: 'Leave days' }).innerText();
  return Number(/(\d+)\s*leave days? left/.exec(text)?.[1] ?? NaN);
}
