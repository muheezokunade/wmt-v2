import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// ADMIN-ROLE, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: the owner's role change on
// Admin › Members and its sheet. The rules are in a07_member_roles.test.sql.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page, within: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async (within) =>
    (await (window as unknown as { axe: { run: (at: string, o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run(within, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id), within);
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`ADMIN-ROLE: change a member's role in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/members');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    const pick = page.getByLabel('Change role (now Member)');
    await expect(pick).toBeVisible();
    await checkScreen(page, testInfo, seen, `member-role-${look}`, 'Members');
    await noViolations(page, 'body');
    await pick.selectOption('admin');
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Make Halimah an admin?' });
    await expect(sheet).toContainText('the membership ends now');
    await checkScreen(page, testInfo, seen, `member-role-sheet-${look}`, 'Members');
    await noViolations(page, '[role="dialog"]'); // what's behind it is covered, so its buttons don't count
    await sheet.getByRole('button', { name: 'Keep as member' }).click();
    await expect(sheet).toHaveCount(0);

    await page.goto('/dev/you/members?admin');
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    await expect(page.getByText('Role', { exact: true })).toBeVisible();
    await expect(page.getByLabel(/Change role/)).toHaveCount(0);
    expect(seen.pageErrors).toEqual([]);
  });
}
