import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UX-TODAY part 4, Close your day (N-21, N-29, P-06, Dec-35): the day in one date form, "locks 11:00pm", Record or
// Write as tabs, a placeholder, "my" on the share rows, a "What's this?" on each part, and tomorrow's prayers named
// as Today names them. Sample data, at 390 in Plain, Dawn and Dusk.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev preview has no app shell, so the two landmark rules are the app layout's job; every other rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`UX-TODAY: Close your day in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/today/close');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText(/\d+ of \d+ done · locks \d/)).toBeVisible();
    await expect(page.getByText(/^\w{3} \d+ \w{3} · Muhasabah$/)).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'How to reflect' }).getByRole('radio')).toHaveCount(2);
    for (const about of ['How was today\\?', 'One thing you are grateful for', 'Your reflection', 'Share this entry with']) {
      await expect(page.getByRole('button', { name: new RegExp(`About ${about}`) })).toBeVisible();
    }
    await expect(page.getByText(/support-plan/)).toHaveCount(0);
    await expect(page.getByText('Salah', { exact: true })).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `ux-today-close-${look}`, 'Close your day');
    await noAxeFailures(page, 'close');
  });
}
