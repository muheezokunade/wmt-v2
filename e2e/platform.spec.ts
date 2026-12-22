import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    // The previews stand alone, without the app's own <main>.
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// MT-05, made-up Spaces and no sign-in, at 390, 820 and 1440. Who may use it, and what a pause does, are in mt05_platform_console.test.sql.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MT-05: platform screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string, heading: string) => {
      await checkScreen(page, testInfo, seen, `platform-${name}-${look}`, heading);
      await noAxeFailures(page, name);
    };
    await page.goto('/dev/you/platform');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('5 Spaces, 282 members. 1 asking for a price.')).toBeVisible();
    await expect(page.getByRole('button', { name: /We Move Tomorrow/ })).toHaveCount(0);
    await check('list', 'All Spaces');
    await page.getByRole('button', { name: 'Approve the price: Sample Circle' }).click();
    await page.getByRole('button', { name: 'Pause: Sample Friends' }).click();
    await page.getByRole('button', { name: 'Pause it' }).click();
    await expect(page.getByText('Say why, in a few words.')).toBeVisible();
    await check('asking', 'All Spaces');
    await page.goto('/dev/you/membership?notice');
    await expect(page.getByText(/You are never charged unless you choose to pay\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel membership' })).toBeVisible();
    await check('notice', 'Membership');
    await page.goto('/dev/paused-space?owner&others');
    await expect(page.getByText('WMT paused it: Checking a report. Only WMT can open it again.')).toBeVisible();
    await check('paused-owner', 'Sample Circle is paused');
    await page.goto('/dev/paused-space');
    await check('paused-member', 'Sample Circle is paused');
  });
}
