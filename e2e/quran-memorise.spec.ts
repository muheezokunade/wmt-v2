import { expect, test } from '@playwright/test';

test('practises one ayah or word at a time from the revision bank and circle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran/revision', { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: /Al-Fatihah, ayah 2/ }).click();
  const ayah = page.getByRole('listitem', { name: 'Al-Fatihah, ayah 2' });
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(0);
  await ayah.getByRole('button', { name: 'Reveal Al-Fatihah, ayah 2' }).click();
  await expect(ayah.locator('[lang="ar"]')).toBeVisible();
  await page.getByRole('tab', { name: 'By word' }).click();
  await ayah.getByRole('button', { name: 'Reveal word 1 of Al-Fatihah, ayah 2' }).click();
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hide all' }).click();
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto('/dev/quran', { waitUntil: 'domcontentloaded' });
  await page.getByRole('region', { name: 'Your circle portions' }).getByRole('link', { name: /Al-Fatihah 2–3/ }).click();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 2' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 3' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 4' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('N-64: revise a portion on its ayat, then say how firm it felt', async ({ page }) => {
  await page.goto('/dev/quran/revision');
  await page.getByRole('link', { name: /^Start with Al-Mulk/ }).click();
  await expect(page).toHaveURL(/memorise\?portion=67.*log=/);
  await page.goto('/dev/quran/memorise?portion=1:2-3&from=revision&log=p1'); // the ayat this preview has
  const finished = page.getByRole('region', { name: 'When you’ve finished' });
  await finished.getByRole('radio', { name: 'Very firm' }).check();
  const sizes = await finished.locator('label:has([type="radio"])').evaluateAll((all) => all.map((el) => { const box = el.getBoundingClientRect(); return Math.min(box.width, box.height); }));
  expect(sizes).toHaveLength(5);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  await finished.getByRole('button', { name: 'Log revision' }).click();
  await expect(finished.getByRole('status')).toContainText('Revision logged.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the page buttons keep their arrows on a phone set to 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/quran/memorise?page=1');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  for (const name of ['Next page', 'Previous page']) {
    const button = page.getByRole('button', { name });
    expect((await button.locator('svg').boundingBox())!.width).toBeGreaterThanOrEqual(18);
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
});
