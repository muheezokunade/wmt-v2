import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UNDO-MISS, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: the list, the search and
// the sheet. The rules are in undo_missed_day.test.sql.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`UNDO-MISS: undo a missed day in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/missed-days');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('link', { name: /Undo a missed day/ })).toHaveAttribute('href', '/admin/missed-days/undo');
    await checkScreen(page, testInfo, seen, `undo-missed-door-${look}`, 'Missed days');

    await page.goto('/dev/you/missed-days/undo');
    await expect(page.getByRole('heading', { name: 'Missed in the last 31 days (5)' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `undo-missed-list-${look}`, 'Undo a missed day');
    await noViolations(page);

    await page.getByLabel('Find a member').fill('hal');
    await expect(page.getByRole('heading', { name: 'Missed in the last 31 days (2)' })).toBeVisible();
    await page.getByRole('button', { name: /Halimah.*blocked by something overdue/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Undo this missed day?' });
    await expect(sheet.getByRole('button', { name: 'Undo the missed day' })).toBeDisabled();
    await sheet.getByLabel('Why was it wrong?').fill('The app was down that evening.');
    await expect(sheet.getByRole('button', { name: 'Undo the missed day' })).toBeEnabled();
    await checkScreen(page, testInfo, seen, `undo-missed-sheet-${look}`, 'Undo a missed day');
    await noViolations(page);
    await sheet.getByRole('button', { name: 'Keep it as missed' }).click();
    await expect(sheet).toHaveCount(0);
    expect(seen.pageErrors).toEqual([]);
  });
}
