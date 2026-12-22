import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev previews have no app shell, so the two landmark rules are the app layout's job; every other rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

// Design 1 (Muheez, 22 Dec): MUST DO is a filled pill in each look's own colours, wherever it's drawn. Sample data at 390.
const COLOURS = { plain: ['rgb(138, 90, 43)', 'rgb(244, 239, 232)'], dawn: ['rgb(99, 45, 2)', 'rgb(247, 223, 181)'], dusk: ['rgb(255, 212, 151)', 'rgb(57, 41, 23)'] };
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`Design 1: the MUST DO pill in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/g1/edit');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const pill = page.getByText('Must do', { exact: true }).first();
    await expect(pill).toBeVisible();
    const style = await pill.evaluate((el) => { const c = getComputedStyle(el); return [c.color, c.backgroundColor, c.textTransform, c.borderRadius]; });
    expect(style.slice(0, 2)).toEqual(COLOURS[look]);
    expect(style[2]).toBe('uppercase');
    await checkScreen(page, testInfo, seen, `must-pill-${look}`);
    await noAxeFailures(page, 'goal editor');
  });
}
