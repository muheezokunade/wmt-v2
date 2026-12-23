import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UX-TODAY part 2 (M-28, N-19, N-20, N-28, N-31): the weekly story's first card, an empty week, the month review's
// rings, and a closed "I slept off" day. Sample data, at 390 in Plain, Dawn and Dusk.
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

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`UX-TODAY part 2 in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/weekly-story');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('of 7 days on track')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Your seven days' }).getByRole('listitem')).toHaveCount(7);
    const close = await page.getByRole('link', { name: 'Close weekly story' }).boundingBox();
    expect(close!.width).toBeGreaterThanOrEqual(44);
    await checkScreen(page, testInfo, seen, `ux-today-2-story-${look}`, '1 of 5 · The week');
    await noAxeFailures(page, 'story');
    await page.goto('/dev/weekly-story?empty');
    await expect(page.getByText('Nothing was tracked this week.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
    await noAxeFailures(page, 'story-empty');
    await page.goto('/dev/looks-states/recap/2026-11-01');
    await expect(page.locator('[data-tone="missed"]').first()).toBeVisible();
    await noAxeFailures(page, 'recap');
    await page.goto('/dev/today/slept-off/2026-12-19');
    await expect(page.getByRole('heading', { name: 'Sat 19 Dec isn’t open to tick' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Leave and grace' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `ux-today-2-slept-${look}`, 'I slept off');
    await noAxeFailures(page, 'slept-closed');
  });
}
