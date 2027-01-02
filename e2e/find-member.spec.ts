import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// FIND-MEMBER (Muheez, 1 January), with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: wherever an
// admin chooses a member from a long list, they type a few letters. "Pause a member" is in pause-requests.spec.ts.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page, within: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async (at) =>
    (await (window as unknown as { axe: { run: (at: string, o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run(at, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id), within)).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`FIND-MEMBER: a buddy, a mentor and who to add to a family in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/you/members');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    await page.getByLabel('Mentor').fill('a');
    await expect(page.getByRole('button', { name: 'Start a support plan' })).toBeDisabled();
    await page.getByLabel('Mentor').fill('');
    await page.getByRole('button', { name: /^Show everyone \(\d+\)$/ }).click();
    const everyone = page.getByRole('list', { name: 'Members to choose from' }).getByRole('button');
    await checkScreen(page, testInfo, seen, `find-buddy-${look}`, 'Members');
    await noViolations(page, 'body');
    await everyone.first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('group', { name: 'New buddy' }).getByRole('button', { name: 'Change' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Pair', exact: true })).toBeEnabled();
    await checkScreen(page, testInfo, seen, `find-buddy-chosen-${look}`, 'Members');

    await page.goto('/dev/family/admin?solo');
    await page.getByRole('button', { name: 'Change buddy' }).click();
    await page.getByLabel('Find a buddy for Sulaiman').fill('yus');
    await expect(page.getByRole('list', { name: 'Members found' }).getByRole('button')).toHaveText(['Yusuf · Ihsan (no buddy)']);
    await checkScreen(page, testInfo, seen, `find-solo-${look}`, 'Families');
    await noViolations(page, 'body');

    await page.goto('/dev/family/admin?find');
    await page.getByRole('region', { name: 'Noor family' }).getByRole('button', { name: 'Add member' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a member to Noor family' });
    await sheet.getByLabel('Member with no family yet').fill('zainab');
    await expect(sheet.getByRole('list', { name: 'Members found' }).getByRole('button')).toHaveText(['Zainab (sister)', 'Zaynab (sister)']);
    await checkScreen(page, testInfo, seen, `find-add-${look}`, 'Families');
    await noViolations(page, '[role="dialog"]');
    await sheet.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Place them' }).click();
    const place = page.getByRole('dialog', { name: /no family yet$/ });
    await place.getByLabel('Find a member').fill('umar');
    await place.getByRole('checkbox', { name: /^Umar/ }).check();
    await place.getByLabel('Find a member').fill('hafsa');
    await expect(place.getByRole('checkbox')).toHaveCount(2);
    await expect(place.getByRole('checkbox', { name: /^Umar/ })).toBeChecked();
    await checkScreen(page, testInfo, seen, `find-place-${look}`, 'Families');
    await noViolations(page, '[role="dialog"]');
    expect(seen.pageErrors).toEqual([]);
  });
}
