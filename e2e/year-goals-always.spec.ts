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

// Design 2 (Muheez, 22 Dec): with the share cards off, Goals › Year still shows her year goals and "Write my … goals"
// or "Change them"; only "Share my … goals" waits for the switch. Sample data, at 390 in Plain, Dawn and Dusk.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`Design 2: year goals with the cards off, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/year');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('Finish the Qur’an twice')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change them' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Share my/ })).toHaveCount(0);
    await expect(page.getByText(/come from Goal-Setting Night/)).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `year-goals-always-${look}`);
    await noAxeFailures(page, 'year goals');
    await page.goto('/dev/goals/year?year=new');
    await expect(page.getByRole('button', { name: /^Write my \d+ goals$/ })).toBeVisible();
  });
}
