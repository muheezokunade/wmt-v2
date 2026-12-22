import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('word-by-word opens the grid and cards render at both sizes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'Card pixel sizes are independent of viewport width');
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: () => false }));
  for (const ayah of ['112:1', '65:3', '2:255']) {
    await page.goto('/dev/quran/share?ayah=' + ayah);
    await page.getByRole('tab', { name: 'Word by word' }).click();
    await expect(page.getByText('Preview meaning 1', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Share your card' });
    // Word meanings are only offered for an ayah short enough to hold them.
    await expect(sheet.getByRole('radio', { name: 'With word meanings' })).toHaveCount(ayah === '112:1' ? 1 : 0);
    await expect(sheet.getByText(/1080/)).toHaveCount(0);
    for (const [size, height] of [['Post (WhatsApp, feed)', 1350], ['Status / story', 1920]] as const) {
      await sheet.getByRole('radio', { name: size }).click();
      const arabicOnly = sheet.getByRole('button', { name: 'Make a card with the Arabic only' });
      await expect(sheet.getByRole('img').or(arabicOnly)).toBeVisible();
      if (await arabicOnly.isVisible()) await arabicOnly.click();
      await expect(sheet.getByRole('img', { name: /^Your card: / })).toBeVisible();
      const event = page.waitForEvent('download');
      await sheet.getByRole('button', { name: 'Save the picture' }).click();
      const download = await event;
      expect(download.suggestedFilename()).toBe('wmt-ayah-' + ayah.replace(':', '-') + '.png');
      const png = await readFile(await download.path());
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, height]);
      await download.saveAs(`test-results/screens/${testInfo.project.name}/quran-${ayah.replace(':', '-')}-${height === 1350 ? 'feed' : 'story'}.png`);
    }
  }
});

test('the word grid fits the ayah sheet at every app width', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/dev/quran/share');
  await page.getByRole('tab', { name: 'Word by word' }).click();
  await expect(page.getByText('Preview meaning 1', { exact: true })).toBeVisible();
  expect(await page.getByRole('dialog').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
