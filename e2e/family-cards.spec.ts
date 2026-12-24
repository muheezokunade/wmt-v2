import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// N-109, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: a family is a card of people and
// their buddies, and its two forms open only when asked for.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`N-109: family cards in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/family/admin');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const ihsan = page.getByRole('region', { name: 'Ihsan family' });
    await expect(ihsan.getByRole('button', { name: 'Pair two members' })).toBeVisible();
    await expect(ihsan.getByRole('button', { name: 'Add member' })).toHaveCount(0); // ten already
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `family-cards-${look}`, 'Families');
    await noViolations(page);

    await ihsan.getByRole('button', { name: 'Pair two members' }).click();
    const sheet = page.getByRole('dialog', { name: 'Pair two members of Ihsan family' });
    await sheet.getByLabel('First member').selectOption({ index: 1 });
    await sheet.getByLabel('Second member').selectOption({ index: 1 });
    await expect(sheet.getByRole('button', { name: 'Pair them' })).toBeEnabled();
    await checkScreen(page, testInfo, seen, `family-pair-${look}`, 'Families');
    await noViolations(page);
    await sheet.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('region', { name: 'Noor family' }).getByRole('button', { name: 'Add member' }).click();
    await expect(page.getByLabel('Member with no family yet')).toBeVisible();
    await checkScreen(page, testInfo, seen, `family-add-${look}`, 'Families');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
