import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-17 (Dec-39): ticking asks first, in a bottom sheet (sample data, no sign-in).
test('Today: a tick goes through the confirm sheet', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/today?at=12:00'); // noon: the sample day locks at 11pm, and a locked day can't be ticked
  const action = page.getByRole('checkbox', { name: /Walk 6,000 steps/ });
  await action.click();
  const sheet = page.getByRole('dialog', { name: 'Are you sure?' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Allaah sees you');
  await checkScreen(page, testInfo, seen, 'today-tick-sheet', 'Today');
  // "Not yet" comes up 15px from where the action was tapped, so the same 400ms holds here: on a fast machine the picture
  // above takes less than that, the tap was dropped and the sheet stayed open (measured: dropped at 250ms, counted at 350).
  await page.waitForTimeout(450);
  await sheet.getByRole('button', { name: 'Not yet' }).click();
  await expect(action).toHaveAttribute('aria-checked', 'false');
  // TODAY-TEN (M-13): at 390 the row now sits where "Not yet" was (15px away), and lib/secondTap.ts drops a tap there inside
  // 400ms. A person pauses; from 434ms on the tap always counts.
  await page.waitForTimeout(450);
  await action.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
  // TODAY-DONE: it folds into the done row, and Show finds it there, ticked.
  await page.getByRole('button', { name: /^\d+ done/ }).click();
  await expect(action).toHaveAttribute('aria-checked', 'true');
});
