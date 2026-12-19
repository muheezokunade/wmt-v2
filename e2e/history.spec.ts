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

// FINISH-YOU, made-up data and no sign-in: History and insights, and the coins earned and spent, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`FINISH-YOU: history and coin screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/history');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('region', { name: 'ON TRACK' })).toContainText('%');
    await expect(page.getByText('Hardest weekday')).toBeVisible();
    await expect(page.getByRole('list', { name: 'December 2026' })).toBeVisible();
    await expect(page.getByRole('listitem', { name: '9 December 2026: Slept off' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `history-${look}`, 'History and insights');
    await noAxeFailures(page, 'history');

    await page.getByRole('button', { name: /^Show \d+ earlier months?$/ }).click();
    await expect(page.getByRole('list', { name: 'August 2026' })).toBeVisible();

    await page.goto('/dev/you/shop?closed');
    const spent = page.getByRole('region', { name: 'Earned and spent' });
    await expect(spent.getByRole('listitem').first()).toBeVisible();
    await checkScreen(page, testInfo, seen, `coins-history-${look}`);
    await noAxeFailures(page, 'coins');
  });
}
