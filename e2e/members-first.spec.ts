import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// M-58, M-59 and N-107, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: who needs the
// admin comes first on Members, and on Families too.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-58, M-59: who needs the admin, first, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/members');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText(/need you today/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `members-first-${look}`, 'Members');
    await noViolations(page);
    await page.goto('/dev/family/admin');
    await page.getByRole('button', { name: 'Place them' }).click();
    await expect(page.getByRole('dialog', { name: '2 members have no family yet' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `families-place-${look}`, 'Families');
    await noViolations(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await checkScreen(page, testInfo, seen, `families-first-${look}`, 'Families');
    expect(seen.pageErrors).toEqual([]);
  });
}

// Reviewer, 27 Dec: the owner's WhatsApp link once covered the line above the number, so a tap meant for the member opened
// WhatsApp. The link is 44 px tall and covers nothing else in the row.
test('MEMBERS-FILTERS: the number’s link never covers the rest of the row', async ({ page }) => {
  await page.goto('/dev/you/members');
  await expect(page.getByText(/need you today/)).toBeVisible();
  const rows = await page.getByRole('link', { name: /^WhatsApp / }).evaluateAll((links) => links.map((link) => {
    const box = link.getBoundingClientRect();
    const row = link.parentElement!.querySelector('button')!;
    const texts = [...row.querySelectorAll('span')].filter((el) => el.childElementCount === 0 && el.textContent!.trim());
    return {
      tall: box.height,
      covers: texts.filter((el) => {
        const t = el.getBoundingClientRect();
        return t.width > 0 && t.left < box.right && t.right > box.left && t.top < box.bottom - 0.5 && t.bottom > box.top + 0.5;
      }).map((el) => el.textContent),
    };
  }));
  expect(rows.length).toBeGreaterThan(3);
  for (const row of rows) {
    expect(row.tall).toBeGreaterThanOrEqual(44);
    expect(row.covers).toEqual([]);
  }
});
