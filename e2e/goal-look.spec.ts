import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// GOAL-LOOK (#27, Reviewer 20 Dec): Add and Edit goal in the look's colours, sample data and no sign-in, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`GOAL-LOOK: Add and Edit goal in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/new');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Save goal' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `goal-new-${look}`, 'New goal');
    await noAxeFailures(page, 'new goal');

    await page.goto('/dev/goals/g1/edit');
    await expect(page.getByText('Commitment window')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport();
    await checkScreen(page, testInfo, seen, `goal-edit-${look}`, 'Edit goal');
    await noAxeFailures(page, 'edit goal');
    await page.getByRole('button', { name: 'Goal options' }).click();
    await expect(page.getByRole('dialog', { name: 'Goal options' }).getByRole('button', { name: 'Delete goal' })).toBeVisible();
  });
}
