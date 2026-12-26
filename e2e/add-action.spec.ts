import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// ADD-ACTION (#27, 22 Dec): mid-month, a new action on a goal she has, in each look. Sample data, no sign-in.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`ADD-ACTION: add an action mid-month in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    const now = new Date();
    await page.clock.setFixedTime(new Date(now.getFullYear(), now.getMonth(), 15, 10, 0));
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/g1/edit');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByText(/You can still add an action\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Add (an|another) action$/ }).click();
    // GOAL-TIME: the action has its own page; a missing name is said beside its field, which is marked.
    await expect(page.getByRole('heading', { name: 'Add an action' })).toBeVisible();
    await page.getByRole('button', { name: 'Add this action' }).click();
    await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await expect(page.getByPlaceholder(/Read 2 pages/)).toHaveAttribute('aria-invalid', 'true');
    await page.screenshot({ path: `test-results/screens/${testInfo.project.name}/add-action-refused-${look}.png` });
    await page.getByPlaceholder(/Read 2 pages/).fill('Evening dhikr');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Add this action' }).click();
    await expect(page.getByText('Added to your goal.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add the action' })).toBeEnabled();
    await expect(page.getByText(/^Your new action counts from/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `add-action-${look}`, 'Edit goal');
    await page.evaluate(axe);
    expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
      rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
    })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`))).toEqual([]);
  });
}
