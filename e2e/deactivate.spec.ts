import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// DEACTIVATE, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: both sheets on Admin › Members,
// and what the member sees while away. The rules are in deactivate_member.test.sql.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

// The sheet is drawn inside the laptop's split view, whose one-line rule once made it wider than itself (UX Auditor, 22 Dec).
async function fitsItself(page: Page, name: string) {
  const sheet = page.getByRole('dialog', { name });
  const box = (await sheet.boundingBox())!;
  for (const part of await sheet.locator('button, p, li, label').all()) {
    const b = (await part.boundingBox())!;
    expect(b.x >= box.x && b.x + b.width <= box.x + box.width, (await part.textContent()) ?? '').toBe(true);
    expect(await part.evaluate((el) => el.scrollWidth <= el.clientWidth || getComputedStyle(el).display === 'inline'), `cut off: ${await part.textContent()}`).toBe(true);
  }
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`DEACTIVATE: deactivate and bring back in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/members');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    await expect(page.getByRole('button', { name: 'Deactivate Halimah' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `deactivate-panel-${look}`, 'Members');
    await page.getByRole('button', { name: 'Deactivate Halimah' }).click();
    const off = page.getByRole('dialog', { name: 'Deactivate Halimah?' });
    await off.getByLabel('Why?').fill('Asked for a break until Ramadan.');
    await expect(off.getByRole('button', { name: 'Deactivate', exact: true })).toBeEnabled();
    await checkScreen(page, testInfo, seen, `deactivate-sheet-${look}`, 'Members');
    await fitsItself(page, 'Deactivate Halimah?');
    await noViolations(page);
    await off.getByRole('button', { name: 'Keep active' }).click();

    await page.getByRole('button', { name: /^Inactive/ }).click();
    await page.getByRole('button', { name: /Ruqayyah/ }).first().click();
    await expect(page.getByText(/by Muheez: “Asked for a break until Ramadan/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `reactivate-panel-${look}`, 'Members');
    await page.getByRole('button', { name: 'Reactivate Ruqayyah' }).click();
    await expect(page.getByRole('dialog', { name: 'Bring Ruqayyah back?' }).getByRole('checkbox')).toBeChecked();
    await checkScreen(page, testInfo, seen, `reactivate-sheet-${look}`, 'Members');
    await fitsItself(page, 'Bring Ruqayyah back?');
    if (testInfo.project.name === '1440') {
      await page.setViewportSize({ width: 1024, height: 768 });
      await fitsItself(page, 'Bring Ruqayyah back?');
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await noViolations(page);

    await page.goto('/dev/inactive');
    await expect(page.getByRole('button', { name: 'Download my data' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `membership-inactive-${look}`, 'Your membership is inactive');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
