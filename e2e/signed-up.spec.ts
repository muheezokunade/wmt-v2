import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// ADMIN-SIGNUPS, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: who signed up on the
// Join page, the filter and the search. The rules are in admin_season_signups.test.sql.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`ADMIN-SIGNUPS: who signed up in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/signed-up');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText(/Showing 50 of 60/)).toBeVisible();
    await page.getByRole('button', { name: 'Show 10 more' }).click();
    await expect(page.getByText(/Showing 60 of 60/)).toBeVisible();
    // UNFINISHED-SIGN-UPS: who didn't finish, and where each stopped.
    await page.getByRole('button', { name: /^Didn’t finish/ }).click();
    await page.getByRole('searchbox').fill('khad');
    await expect(page.getByText(/Showing 5 of 5/)).toBeVisible();
    await expect(page.getByText('Signed in, never joined').first()).toBeVisible();
    await page.getByRole('button', { name: /^All/ }).click();
    await page.getByRole('searchbox').fill('su');
    await expect(page.getByText('IN WMT', { exact: true }).first()).toBeVisible();
    await checkScreen(page, testInfo, seen, `signed-up-${look}`, 'Who signed up');
    await noViolations(page);
    await page.goto('/dev/signed-up?none');
    await expect(page.getByText('No one has signed up yet.')).toBeVisible();
    expect(seen.pageErrors).toEqual([]);
  });
}

// UX Auditor, 23 Dec: beside the admin menu at 1024 the list has 704px, and the four columns needed 750. The sample page
// has no menu, so its width is given here.
test('ADMIN-SIGNUPS: the four columns fit beside the menu on a small laptop', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '1440', 'a laptop');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/dev/signed-up');
  await expect(page.getByText(/Showing 50 of 60/)).toBeVisible();
  const wide = await page.getByRole('list').last().evaluate((list) => {
    list.style.width = '704px';
    return [list.scrollWidth - list.clientWidth, Math.max(...[...list.children].map((row) => row.scrollWidth - row.clientWidth))];
  });
  expect(wide).toEqual([0, 0]);
});
