import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// SHARED-WITH-YOU (D-18, Dec-40), with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: what a
// member's family and buddy shared from Close your day can be read, from a row on the Family page.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`SHARED-WITH-YOU: the row and the page in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/family?shared');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('link', { name: /Shared with you/ })).toContainText('From Halimah, Yusuf and 1 other');
    await checkScreen(page, testInfo, seen, `shared-row-${look}`, 'Ihsan family');
    await noViolations(page);
    await page.goto('/dev/family');
    await expect(page.getByText('Check-ins')).toBeVisible();
    await expect(page.getByText('Shared with you')).toHaveCount(0);

    await page.goto('/dev/family/shared');
    await expect(page.getByRole('button', { name: /Play voice note from Yusuf/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `shared-page-${look}`, 'Shared with you');
    await noViolations(page);
    await page.goto('/dev/family/shared?nothing');
    await expect(page.getByText(/Nothing in the last 14 days/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `shared-nothing-${look}`, 'Shared with you');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
