import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { checkScreen, signIn, watch } from './support';

// D-05 on staging, end to end for the member: a missed day's items show on Today, the voice note is
// cleared with a 100-coin bail-out, and the donation proof is uploaded for an admin to confirm.
// e2e/setup-missed-day.sql gives the test member the missed day. The admin's side is in pgTAP 12.
test('AP-04: missed day: Today card, bail out of the voice note, send the donation proof', async ({ page }, testInfo) => {
  test.skip(!process.env.CI && !existsSync('e2e/.auth/missed-0.json'), 'needs the dedicated staging test member');
  test.skip(testInfo.project.name !== '390', 'runs once: it changes the test member');
  const seen = watch(page);
  const session = 'e2e/.auth/missed-' + testInfo.retry + '.json';
  expect(existsSync(session), 'dedicated missed-day attempt session must exist').toBe(true);
  // AP-04: no other test can consume this attempt's missed-day items or token.
  const timings: Array<{ status: number; ms: number }> = [];
  page.on('response', response => {
    const request = response.request();
    if (request.url().startsWith('https://ymyijyrbcnudogecvacd.supabase.co/rest/v1/')) {
      const timing = request.timing();
      timings.push({ status: response.status(), ms: Math.round(Math.max(0, timing.responseEnd)) });
    }
  });
  try {
  await signIn(page, session);
  await page.goto('/today');

  // The voice note is due first.
  await expect(page.getByText(/You missed yesterday\. Record your voice note by/)).toBeVisible();
  await page.getByRole('link', { name: 'Record voice note' }).click();
  await expect(page.getByText('You missed a day')).toBeVisible();
  await expect(page.getByText(/5-minute voice note · due by/)).toBeVisible();
  await checkScreen(page, testInfo, seen, 'missed-voice-note', 'Voice note');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Use 100 coins instead' }).click();

  // Back on Today, the donation is next.
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText(/Give ₦5,000 to a charity and upload the proof by/)).toBeVisible();
  await page.getByRole('link', { name: 'Upload proof' }).click();
  await expect(page.getByRole('heading', { name: 'Upload the proof' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: receipt() });
  await page.getByRole('button', { name: 'Send proof' }).click();

  // Sent: Today has nothing left to do for that day.
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText(/upload the proof by|Record your voice note by/)).toHaveCount(0);
  expect(seen.pageErrors).toEqual([]);
  } finally {
    await testInfo.attach('staging-rest-timings', { body: JSON.stringify(timings), contentType: 'application/json' });
  }
});

/** A small real PNG (the app resizes images in a canvas before upload). */
function receipt(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGM4cecDSYhhVMOohuGrAQC2PpQfRAaKPgAAAABJRU5ErkJggg==',
    'base64',
  );
}
