import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// M-21, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: the app asks, in its own sheet,
// before removing someone from a family, changing brother or sister, or spending coins.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-21: asks first in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/family/admin');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const remove = page.getByRole('button', { name: /^Remove / }).first();
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await checkScreen(page, testInfo, seen, `ask-family-${look}`, 'Families');
    await remove.click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
    await checkScreen(page, testInfo, seen, `ask-remove-${look}`, 'Families');
    await noViolations(page);
    await page.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/dev/you/members');
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    await page.getByRole('button', { name: 'Change to brother' }).click();
    await expect(page.getByRole('dialog', { name: 'Change Halimah to brother?' })).toContainText('the pair with Zainab ends today');
    await checkScreen(page, testInfo, seen, `ask-gender-${look}`, 'Members');
    await noViolations(page);

    await page.goto('/dev/looks/missed/note?coins');
    await page.getByRole('button', { name: 'Use 100 coins instead' }).click();
    await expect(page.getByRole('dialog', { name: 'Use 100 coins instead?' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `ask-coins-${look}`, 'Voice note');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
