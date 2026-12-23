import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// D-05 on staging, end to end for the member: a missed day's items show on Today, the voice note is
// cleared with a 100-coin bail-out, and the donation proof is uploaded for an admin to confirm.
// e2e/setup-missed-day.sql gives the test member the missed day. The admin's side is in pgTAP 12.
test('missed day: Today card, bail out of the voice note, send the donation proof', async ({ page }, testInfo) => {
  test.skip(!hasMember(), 'needs the staging test member');
  test.skip(testInfo.project.name !== '390', 'runs once: it changes the test member');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/today');

  // The voice note is due first. The day was two days ago (setup-missed-day.sql), so it's named, not called "yesterday".
  await expect(page.getByText(/You missed on \w{3} \d{1,2} \w{3}\. Record your voice note by/)).toBeVisible();
  await page.getByRole('link', { name: 'Record voice note' }).click();
  await expect(page.getByText('You missed a day')).toBeVisible();
  await expect(page.getByText(/5-minute voice note · due (today|tomorrow), /)).toBeVisible(); // M-27: with its day
  await checkScreen(page, testInfo, seen, 'missed-voice-note', 'Voice note');
  await page.getByRole('button', { name: 'Use 100 coins instead' }).click();
  await page.getByRole('dialog', { name: 'Use 100 coins instead?' }).getByRole('button', { name: 'Use 100 coins' }).click();

  // Back on Today, the donation is next.
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText(/Give ₦5,000 to a charity and upload the proof by/)).toBeVisible();
  await page.getByRole('link', { name: 'Upload proof' }).click();
  await expect(page.getByRole('heading', { name: 'Upload the proof' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: receipt() });
  await page.getByRole('button', { name: 'Send proof' }).click();

  // Sent: Today has nothing left to do for that day. (After 11pm the day that just closed has its own voice note.)
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText(/upload the proof by/)).toHaveCount(0);
  expect(seen.pageErrors).toEqual([]);
});

/** A small real PNG (the app resizes images in a canvas before upload). */
function receipt(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGM4cecDSYhhVMOohuGrAQC2PpQfRAaKPgAAAABJRU5ErkJggg==',
    'base64',
  );
}
