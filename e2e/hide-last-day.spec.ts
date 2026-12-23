import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// HIDE-ALL, with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: hiding everything a member posted in
// the last 24 hours. The rules are in hide_last_day.test.sql.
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
  test(`HIDE-ALL: a member's last day in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    const shot = async (name: string) => {
      if (process.env.HIDE_SHOTS) await page.screenshot({ path: `${process.env.HIDE_SHOTS}/${name}-${look}-${testInfo.project.name}.png` });
    };
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/members?posted');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    // Nothing for someone who hasn't posted.
    await page.getByRole('button', { name: /Halimah/ }).first().click();
    await expect(page.getByRole('button', { name: 'Deactivate Halimah' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide them all' })).toHaveCount(0);

    await page.goto('/dev/you/members?posted');
    await page.getByRole('button', { name: /Tunde/ }).first().click();
    await expect(page.getByText('42 posts and 17 comments in the last 24 hours.')).toBeVisible();
    await page.getByRole('button', { name: 'Deactivate Tunde' }).scrollIntoViewIfNeeded();
    await shot('all-panel');
    await checkScreen(page, testInfo, seen, `hide-all-panel-${look}`, 'Members');
    await page.getByRole('button', { name: 'Hide them all' }).click();
    const name = 'Hide everything Tunde posted in the last 24 hours?';
    await expect(page.getByRole('dialog', { name }).getByRole('button', { name: 'Hide 42 posts and 17 comments' })).toBeEnabled();
    await shot('all-ask');
    await checkScreen(page, testInfo, seen, `hide-all-sheet-${look}`, 'Members');
    await fitsItself(page, name);
    await noViolations(page);

    await page.goto('/dev/you/members?posted=hidden');
    await page.getByRole('button', { name: /Tunde/ }).first().click();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await page.getByRole('button', { name: 'Deactivate Tunde' }).scrollIntoViewIfNeeded();
    await shot('all-hidden');
    await checkScreen(page, testInfo, seen, `hide-all-hidden-${look}`, 'Members');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
