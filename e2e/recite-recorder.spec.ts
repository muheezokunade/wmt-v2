import { expect, test, type Page } from '@playwright/test';

// RECITE-TO part 1 (Reviewer, #830 26 Dec 03:42): on the recitation screens (sample data under /dev) the round button stays a
// circle in every state, Redo and Send line up with the card's text, and after tapping Record focus stays on the round button
// instead of falling to the page. Chrome only: it can stand in for a microphone.
test.use({
  permissions: ['microphone'], serviceWorkers: 'block',
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], executablePath: process.env.PW_CHROMIUM || undefined },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'No stand-in microphone');

async function roundAndLinedUp(page: Page, round: string) {
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Record / }) });
  const text = await card.getByRole('heading', { name: /^Record / }).boundingBox();
  const big = await page.getByRole('button', { name: round }).boundingBox();
  const redo = await page.getByRole('button', { name: 'Redo' }).boundingBox();
  const send = await page.getByRole('button', { name: 'Send', exact: true }).boundingBox();
  const cardBox = await card.boundingBox();
  expect(big && Math.abs(big.width - big.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(redo!.x - text!.x)).toBeLessThanOrEqual(1);
  // The card's padding is the same on both sides.
  const padding = text!.x - cardBox!.x;
  expect(Math.abs(cardBox!.x + cardBox!.width - padding - (send!.x + send!.width))).toBeLessThanOrEqual(1);
}

test('recording a recitation: the round button stays round, the buttons line up, and focus stays on it', async ({ page }) => {
  await page.goto('/dev/quran/recite-new?chosen');
  await roundAndLinedUp(page, 'Start recording');
  await page.getByRole('button', { name: 'Start recording' }).click();
  const stop = page.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toBeFocused();
  await roundAndLinedUp(page, 'Stop recording');
  await expect.poll(async () => (await page.getByRole('timer').innerText()) !== '0:00', { timeout: 10_000 }).toBe(true);
  await stop.click();
  await expect(page.getByRole('button', { name: 'Play your note' })).toBeFocused();
  await roundAndLinedUp(page, 'Play your note');
});
