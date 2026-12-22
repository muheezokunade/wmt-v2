import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** The preview stands without the app's own <main>, so not the two rules about that. */
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } })
    .axe.run({ rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } } })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// N-118, made-up data and no sign-in: no paths, build codes or time-zone identifiers in front of an admin.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`N-118: Problems, Missed days and Events in plain words, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/looks/problems');
    await expect(page.getByText('On: Today').first()).toBeVisible();
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const code = page.getByText(/page \/today, app version/).first();
    await expect(code).toBeHidden();
    const details = page.getByText('Details', { exact: true }).first();
    expect((await details.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await details.click();
    await expect(code).toBeVisible();
    await checkScreen(page, testInfo, seen, `codes-problems-${look}`, 'Problems');
    await noAxeFailures(page, 'problems');

    await page.goto('/dev/you/missed-days');
    await page.getByRole('button', { name: /Donation ₦5,000/ }).click(); // M-64: on a phone or a tablet an item opens on its own
    await expect(page.getByText(/^Due .*, Lagos time/)).toBeVisible();
    await expect(page.getByText(/Africa\//)).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `codes-missed-${look}`, 'Missed days');

    await page.goto('/dev/admin-events');
    const link = page.getByRole('link', { name: 'View public page: Goal-Setting Night' });
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByText(/No public page until you publish it/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `codes-events-${look}`, 'Events');
    await noAxeFailures(page, 'events');
  });
}
