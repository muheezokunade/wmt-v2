import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// STAR-NOTE (Reviewer, 22 Dec): on Community > Voice notes, her own note has a Star that keeps it past 90 days.
// Made-up data, at 390 in Plain, Dawn and Dusk.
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
  test(`STAR-NOTE: her own voice note has a Star, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/community/voices?starred');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const more = page.getByRole('button', { name: /^More options for your voice note/ });
    await expect(more).toHaveCount(1);
    await more.click();
    await expect(page.getByRole('button', { name: /^Star(red)? / })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Star(red)? your voice note/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Kept after 90 days, until you unstar or delete it.')).toBeVisible();
    await checkScreen(page, testInfo, seen, `star-note-${look}`, 'Community');
    await noAxeFailures(page, 'voices');
    // An admin looking at other members' notes is never offered their star.
    await page.goto('/dev/community/voices?as=admin');
    await expect(page.getByRole('button', { name: /^Star(red)? / })).toHaveCount(0);
  });
}
